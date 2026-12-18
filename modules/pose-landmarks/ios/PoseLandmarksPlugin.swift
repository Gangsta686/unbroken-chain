import CoreMedia
import CoreVideo
import Foundation
import MediaPipeTasksVision
import UIKit
import VisionCamera

/// VisionCamera frame processor plugin: one MediaPipe Pose Landmarker (lite model, CPU, video mode)
/// per instance. Frames are processed in memory on the camera queue and dropped right after;
/// nothing is written to disk or sent anywhere.
///
/// The camera must stream BGRA frames (`pixelFormat="rgb"`). MediaPipe returns points in the
/// coordinates of the buffer as the sensor delivers it, so they are turned upright (portrait) here,
/// with the same rotation the frame needs to be shown upright.
@objc(PoseLandmarksPlugin)
public final class PoseLandmarksPlugin: FrameProcessorPlugin {
  private static let pluginName = "poseLandmarks"
  private static let modelName = "pose_landmarker_lite"
  private static let defaultConfidence: Float = 0.5
  private static let maxFrameGapMs = 1_000
  private static let pauseGapMs = 1_000

  private final class WeakBox {
    weak var plugin: PoseLandmarksPlugin?
    init(_ plugin: PoseLandmarksPlugin) { self.plugin = plugin }
  }

  private static let registryLock = NSLock()
  private static var isRegistered = false
  private static var live: [Int: WeakBox] = [:]

  private let lock = NSLock()
  private let instanceId: Int
  private let minDetection: Float
  private let minPresence: Float
  private let minTracking: Float
  private var landmarker: PoseLandmarker?
  private var isReleased = false
  private var hasInitFailed = false
  private var lastTimestampMs = Int.min
  private var lastCameraMs = Int.min
  private var offsetMs = 0
  private var hasLoggedDetectError = false

  public override init(proxy: VisionCameraProxyHolder, options: [AnyHashable: Any]?) {
    instanceId = (options?["instanceId"] as? NSNumber)?.intValue ?? 0
    minDetection = PoseLandmarksPlugin.confidence(options, "minPoseDetectionConfidence")
    minPresence = PoseLandmarksPlugin.confidence(options, "minPosePresenceConfidence")
    minTracking = PoseLandmarksPlugin.confidence(options, "minTrackingConfidence")
    super.init(proxy: proxy, options: options)
  }

  public override func callback(_ frame: Frame, withArguments arguments: [AnyHashable: Any]?) -> Any? {
    lock.lock()
    defer { lock.unlock() }
    if isReleased { return nil }
    guard let detector = landmarker ?? createLandmarker() else {
      return ["error": "model"]
    }
    guard let pixelBuffer = CMSampleBufferGetImageBuffer(frame.buffer),
          CVPixelBufferGetPixelFormatType(pixelBuffer) == kCVPixelFormatType_32BGRA else {
      return ["error": "pixel_format"]
    }

    let rotation = PoseLandmarksPlugin.rotationDegrees(frame.orientation)
    let width = CVPixelBufferGetWidth(pixelBuffer)
    let height = CVPixelBufferGetHeight(pixelBuffer)
    let isSideways = rotation == 90 || rotation == 270

    // Int(_:) traps on NaN or infinity: a frame without a usable time is skipped.
    let cameraTime = frame.timestamp
    guard cameraTime.isFinite else { return nil }
    let timestampMs = nextTimestampMs(Int(cameraTime))

    let result: PoseLandmarkerResult
    do {
      let image = try MPImage(sampleBuffer: frame.buffer, orientation: PoseLandmarksPlugin.imageOrientation(rotation))
      result = try detector.detect(videoFrame: image, timestampInMilliseconds: timestampMs)
    } catch {
      if !hasLoggedDetectError {
        NSLog("PoseLandmarks: detection failed on a frame, dropping it: %@", error.localizedDescription)
        hasLoggedDetectError = true
      }
      return nil
    }

    var output: [String: Any] = [
      "t": Double(timestampMs),
      "w": isSideways ? height : width,
      "h": isSideways ? width : height,
      "mirrored": frame.isMirrored,
    ]
    if let pose = result.landmarks.first, !pose.isEmpty {
      var values: [Double] = []
      values.reserveCapacity(pose.count * 4)
      for landmark in pose {
        let x = Double(landmark.x)
        let y = Double(landmark.y)
        // Clockwise rotation of a normalized point, matching the rotation applied to the image.
        switch rotation {
        case 90:
          values.append(1 - y)
          values.append(x)
        case 180:
          values.append(1 - x)
          values.append(1 - y)
        case 270:
          values.append(y)
          values.append(1 - x)
        default:
          values.append(x)
          values.append(y)
        }
        values.append(Double(landmark.z))
        values.append(landmark.visibility?.doubleValue ?? 0)
      }
      output["landmarks"] = values
    }
    return output
  }

  /// Frame time for MediaPipe and the coach: strictly increasing milliseconds that follow the camera
  /// clock. When that clock jumps (camera switched, app paused), time continues pauseGapMs after the
  /// last frame: the coach sees a short pause and drops a half-done rep, and a long pause never counts
  /// as time spent holding a position.
  private func nextTimestampMs(_ cameraMs: Int) -> Int {
    if lastCameraMs != Int.min && (cameraMs <= lastCameraMs || cameraMs - lastCameraMs > PoseLandmarksPlugin.maxFrameGapMs) {
      offsetMs = lastTimestampMs + PoseLandmarksPlugin.pauseGapMs - cameraMs
    }
    lastCameraMs = cameraMs
    var timestampMs = cameraMs + offsetMs
    if timestampMs <= lastTimestampMs { timestampMs = lastTimestampMs + 1 }
    lastTimestampMs = timestampMs
    return timestampMs
  }

  /// Drops the detector and its memory. Frames that arrive later are ignored.
  func release() {
    lock.lock()
    defer { lock.unlock() }
    isReleased = true
    landmarker = nil
  }

  private func createLandmarker() -> PoseLandmarker? {
    if hasInitFailed { return nil }
    guard let path = PoseLandmarksPlugin.modelPath() else {
      hasInitFailed = true
      NSLog("PoseLandmarks: %@.task is missing from the app bundle", PoseLandmarksPlugin.modelName)
      return nil
    }
    let options = PoseLandmarkerOptions()
    options.baseOptions.modelAssetPath = path
    options.runningMode = .video
    options.numPoses = 1
    options.minPoseDetectionConfidence = minDetection
    options.minPosePresenceConfidence = minPresence
    options.minTrackingConfidence = minTracking
    options.shouldOutputSegmentationMasks = false
    do {
      let created = try PoseLandmarker(options: options)
      landmarker = created
      return created
    } catch {
      hasInitFailed = true
      NSLog("PoseLandmarks: could not start the pose landmarker: %@", error.localizedDescription)
      return nil
    }
  }

  // MARK: - Registry

  /// Makes the plugin available to `VisionCameraProxy.initFrameProcessorPlugin`. Idempotent.
  static func register() -> Bool {
    registryLock.lock()
    defer { registryLock.unlock() }
    if !isRegistered {
      FrameProcessorPluginRegistry.addFrameProcessorPlugin(pluginName) { proxy, options in
        let plugin = PoseLandmarksPlugin(proxy: proxy, options: options)
        PoseLandmarksPlugin.track(plugin)
        return plugin
      }
      isRegistered = true
    }
    return true
  }

  private static func track(_ plugin: PoseLandmarksPlugin) {
    registryLock.lock()
    let stale = live[plugin.instanceId]?.plugin
    live[plugin.instanceId] = WeakBox(plugin)
    registryLock.unlock()
    // An instance with the same id is a stale one from an earlier mount: free it now.
    if let stale = stale, stale !== plugin { stale.release() }
  }

  static func release(instanceId: Int) {
    registryLock.lock()
    let plugin = live.removeValue(forKey: instanceId)?.plugin
    registryLock.unlock()
    plugin?.release()
  }

  static func releaseAll() {
    registryLock.lock()
    let plugins = live.values.compactMap { $0.plugin }
    live.removeAll()
    registryLock.unlock()
    plugins.forEach { $0.release() }
  }

  // MARK: - Helpers

  private static func modelPath() -> String? {
    if let path = Bundle.main.path(forResource: modelName, ofType: "task") { return path }
    return Bundle(for: PoseLandmarksPlugin.self).path(forResource: modelName, ofType: "task")
  }

  /// Degrees to turn the buffer clockwise so it appears upright. VisionCamera 4.7.3 reports the
  /// frame's own orientation (the opposite of the UIImage.Orientation offset): `.left` is a frame
  /// that has to turn 90° clockwise, `.right` one that has to turn 270° (see VisionCamera's
  /// UIImageOrientation+descriptor.h and the rotation in useSkiaFrameProcessor).
  /// VisionCamera reports only the four non-mirrored values (mirroring comes as `frame.isMirrored`).
  private static func rotationDegrees(_ orientation: UIImage.Orientation) -> Int {
    switch orientation {
    case .left: return 90
    case .down: return 180
    case .right: return 270
    default: return 0
    }
  }

  /// MediaPipe accepts only the four non-mirrored orientations.
  private static func imageOrientation(_ rotation: Int) -> UIImage.Orientation {
    switch rotation {
    case 90: return .right
    case 180: return .down
    case 270: return .left
    default: return .up
    }
  }

  private static func confidence(_ options: [AnyHashable: Any]?, _ key: String) -> Float {
    guard let value = (options?[key] as? NSNumber)?.floatValue else { return defaultConfidence }
    return min(max(value, 0), 1)
  }
}
