package expo.modules.poselandmarks

import android.content.Context
import android.graphics.PixelFormat
import android.media.Image
import android.util.Log
import com.google.mediapipe.framework.image.ByteBufferImageBuilder
import com.google.mediapipe.framework.image.MPImage
import com.google.mediapipe.tasks.core.BaseOptions
import com.google.mediapipe.tasks.core.Delegate
import com.google.mediapipe.tasks.vision.core.ImageProcessingOptions
import com.google.mediapipe.tasks.vision.core.RunningMode
import com.google.mediapipe.tasks.vision.poselandmarker.PoseLandmarker
import com.mrousavy.camera.core.types.Orientation
import com.mrousavy.camera.frameprocessors.Frame
import com.mrousavy.camera.frameprocessors.FrameProcessorPlugin
import com.mrousavy.camera.frameprocessors.FrameProcessorPluginRegistry
import java.nio.ByteBuffer
import java.nio.ByteOrder

/** What the plugin reads from a frame up front, while the frame is still open. */
private class FrameInfo(
  val image: Image,
  val orientation: Orientation,
  val cameraMs: Long,
  val isMirrored: Boolean,
  val format: Int,
  val pixelStride: Int?,
  val width: Int,
  val height: Int
)

/**
 * VisionCamera frame processor plugin: one MediaPipe Pose Landmarker (lite model, CPU, VIDEO mode)
 * per instance. Frames are processed in memory on the camera thread and dropped right after;
 * nothing is written to disk or sent anywhere.
 *
 * The camera must stream RGBA frames (`pixelFormat="rgb"`): MediaPipe cannot read YUV images.
 * MediaPipe returns points in the coordinates of the buffer as the sensor delivers it, so they are
 * turned upright (portrait) here, with the same rotation the frame needs to be shown upright.
 */
class PoseLandmarksPlugin(
  private val context: Context,
  options: Map<String, Any>?
) : FrameProcessorPlugin() {
  private val lock = Any()
  private val instanceId = (options?.get("instanceId") as? Number)?.toInt() ?: 0
  private val minDetection = confidence(options, "minPoseDetectionConfidence")
  private val minPresence = confidence(options, "minPosePresenceConfidence")
  private val minTracking = confidence(options, "minTrackingConfidence")

  private var landmarker: PoseLandmarker? = null
  private var modelBuffer: ByteBuffer? = null
  private var pixels: ByteBuffer? = null
  private var isReleased = false
  private var hasInitFailed = false
  private var lastTimestampMs = Long.MIN_VALUE
  private var lastCameraMs = Long.MIN_VALUE
  private var offsetMs = 0L
  private var hasLoggedDetectError = false

  override fun callback(frame: Frame, params: Map<String, Any>?): Any? {
    synchronized(lock) {
      if (isReleased) return null
      val detector = landmarker ?: createLandmarker() ?: return errorResult("model")

      // A frame can already be closed (FrameInvalidError, IllegalStateException) when the camera
      // stops: skip it.
      val info = try {
        val image = frame.image
        FrameInfo(
          image = image,
          orientation = frame.orientation,
          cameraMs = frame.timestamp / NANOS_PER_MILLI,
          isMirrored = frame.isMirrored,
          format = image.format,
          pixelStride = image.planes.firstOrNull()?.pixelStride,
          width = image.width,
          height = image.height
        )
      } catch (error: Throwable) {
        return null
      }
      if (info.format != PixelFormat.RGBA_8888 || info.pixelStride != BYTES_PER_PIXEL) {
        return errorResult("pixel_format")
      }
      val image = info.image
      val width = info.width
      val height = info.height
      val rotation = rotationDegrees(info.orientation)
      val isSideways = rotation == 90 || rotation == 270
      val uprightWidth = if (isSideways) height else width
      val uprightHeight = if (isSideways) width else height

      val timestampMs = nextTimestampMs(info.cameraMs)

      val result = try {
        val mpImage = ByteBufferImageBuilder(copyPixels(image, width, height), width, height, MPImage.IMAGE_FORMAT_RGBA).build()
        val processing = ImageProcessingOptions.builder().setRotationDegrees(rotation).build()
        try {
          detector.detectForVideo(mpImage, processing, timestampMs)
        } finally {
          mpImage.close()
        }
      } catch (error: Exception) {
        if (!hasLoggedDetectError) {
          Log.w(TAG, "Pose detection failed on a frame; dropping it", error)
          hasLoggedDetectError = true
        }
        return null
      }

      val output = HashMap<String, Any>(5)
      output["t"] = timestampMs.toDouble()
      output["w"] = uprightWidth
      output["h"] = uprightHeight
      output["mirrored"] = info.isMirrored
      val pose = result.landmarks().firstOrNull()
      if (pose != null && pose.isNotEmpty()) {
        val values = ArrayList<Any>(pose.size * VALUES_PER_LANDMARK)
        for (landmark in pose) {
          val x = landmark.x()
          val y = landmark.y()
          // Clockwise rotation of a normalized point, matching the rotation applied to the image.
          val uprightX = when (rotation) {
            90 -> 1f - y
            180 -> 1f - x
            270 -> y
            else -> x
          }
          val uprightY = when (rotation) {
            90 -> x
            180 -> 1f - y
            270 -> 1f - x
            else -> y
          }
          values.add(uprightX.toDouble())
          values.add(uprightY.toDouble())
          values.add(landmark.z().toDouble())
          values.add(landmark.visibility().orElse(0f).toDouble())
        }
        output["landmarks"] = values
      }
      return output
    }
  }

  /**
   * Frame time for MediaPipe and the coach: strictly increasing milliseconds that follow the camera
   * clock. When that clock jumps (camera switched, app paused), time continues PAUSE_GAP_MS after the
   * last frame: the coach sees a short pause and drops a half-done rep, and a long pause never counts
   * as time spent holding a position.
   */
  private fun nextTimestampMs(cameraMs: Long): Long {
    if (lastCameraMs != Long.MIN_VALUE && (cameraMs <= lastCameraMs || cameraMs - lastCameraMs > MAX_FRAME_GAP_MS)) {
      offsetMs = lastTimestampMs + PAUSE_GAP_MS - cameraMs
    }
    lastCameraMs = cameraMs
    var timestampMs = cameraMs + offsetMs
    if (timestampMs <= lastTimestampMs) timestampMs = lastTimestampMs + 1
    lastTimestampMs = timestampMs
    return timestampMs
  }

  /** Closes the detector and frees its native memory. Frames that arrive later are ignored. */
  fun release() {
    synchronized(lock) {
      isReleased = true
      try {
        landmarker?.close()
      } catch (error: Exception) {
        Log.w(TAG, "Could not close the pose landmarker", error)
      }
      landmarker = null
      modelBuffer = null
      pixels = null
    }
  }

  private fun createLandmarker(): PoseLandmarker? {
    if (hasInitFailed) return null
    return try {
      val model = modelBuffer ?: loadModel().also { modelBuffer = it }
      val baseOptions = BaseOptions.builder()
        .setModelAssetBuffer(model)
        .setDelegate(Delegate.CPU)
        .build()
      val options = PoseLandmarker.PoseLandmarkerOptions.builder()
        .setBaseOptions(baseOptions)
        .setRunningMode(RunningMode.VIDEO)
        .setNumPoses(1)
        .setMinPoseDetectionConfidence(minDetection)
        .setMinPosePresenceConfidence(minPresence)
        .setMinTrackingConfidence(minTracking)
        .setOutputSegmentationMasks(false)
        .build()
      PoseLandmarker.createFromOptions(context, options).also { landmarker = it }
    } catch (error: Throwable) {
      hasInitFailed = true
      Log.e(TAG, "Could not start the pose landmarker", error)
      null
    }
  }

  /** Reads the model into a direct buffer, so it works whether or not the asset is compressed. */
  private fun loadModel(): ByteBuffer {
    val bytes = context.assets.open(MODEL_ASSET).use { it.readBytes() }
    val buffer = ByteBuffer.allocateDirect(bytes.size).order(ByteOrder.nativeOrder())
    buffer.put(bytes)
    buffer.rewind()
    return buffer
  }

  /** Tightly packed RGBA copy of the frame; rows of camera buffers may carry padding. */
  private fun copyPixels(image: Image, width: Int, height: Int): ByteBuffer {
    val plane = image.planes[0]
    val rowBytes = width * BYTES_PER_PIXEL
    val size = rowBytes * height
    val target = pixels?.takeIf { it.capacity() == size }
      ?: ByteBuffer.allocateDirect(size).order(ByteOrder.nativeOrder()).also { pixels = it }
    target.clear()
    val source = plane.buffer.duplicate()
    val rowStride = plane.rowStride
    if (rowStride == rowBytes) {
      source.clear()
      source.limit(size)
      target.put(source)
    } else {
      for (row in 0 until height) {
        val start = row * rowStride
        source.clear()
        source.position(start)
        source.limit(start + rowBytes)
        target.put(source)
      }
    }
    target.rewind()
    return target
  }

  private fun errorResult(code: String): Map<String, Any> = hashMapOf("error" to code)

  companion object {
    const val NAME = "poseLandmarks"
    private const val TAG = "PoseLandmarks"
    private const val MODEL_ASSET = "pose_landmarker_lite.task"
    private const val BYTES_PER_PIXEL = 4
    private const val VALUES_PER_LANDMARK = 4
    private const val NANOS_PER_MILLI = 1_000_000L
    private const val MAX_FRAME_GAP_MS = 1_000L
    private const val PAUSE_GAP_MS = 1_000L
    private const val DEFAULT_CONFIDENCE = 0.5f

    private var isRegistered = false
    private val live = HashMap<Int, PoseLandmarksPlugin>()

    /** Makes the plugin available to `VisionCameraProxy.initFrameProcessorPlugin`. Idempotent. */
    @Synchronized
    fun register(): Boolean {
      if (!isRegistered) {
        FrameProcessorPluginRegistry.addFrameProcessorPlugin(NAME) { proxy, options ->
          val plugin = PoseLandmarksPlugin(proxy.context.applicationContext, options)
          track(plugin)
          plugin
        }
        isRegistered = true
      }
      return true
    }

    @Synchronized
    private fun track(plugin: PoseLandmarksPlugin) {
      // An instance with the same id is a stale one from an earlier mount: free it now.
      live.put(plugin.instanceId, plugin)?.takeIf { it !== plugin }?.release()
    }

    /** Releases one instance (by the id given from JS). */
    fun release(instanceId: Int) {
      val plugin = synchronized(this) { live.remove(instanceId) }
      plugin?.release()
    }

    /** Releases every instance, e.g. when the React context goes away. */
    fun releaseAll() {
      val plugins = synchronized(this) { live.values.toList().also { live.clear() } }
      plugins.forEach { it.release() }
    }

    /**
     * Degrees to turn the buffer clockwise so it appears upright. VisionCamera reports the frame's
     * own orientation, which is the reverse of CameraX's `rotationDegrees`.
     */
    private fun rotationDegrees(orientation: Orientation): Int =
      when (orientation.reversed()) {
        Orientation.PORTRAIT -> 0
        Orientation.LANDSCAPE_LEFT -> 90
        Orientation.PORTRAIT_UPSIDE_DOWN -> 180
        Orientation.LANDSCAPE_RIGHT -> 270
      }

    private fun confidence(options: Map<String, Any>?, key: String): Float {
      val value = (options?.get(key) as? Number)?.toFloat() ?: return DEFAULT_CONFIDENCE
      return value.coerceIn(0f, 1f)
    }
  }
}
