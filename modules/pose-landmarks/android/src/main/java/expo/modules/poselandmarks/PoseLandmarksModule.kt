package expo.modules.poselandmarks

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/** JS entry points of the pose plugin: register it with VisionCamera, free a detector. */
class PoseLandmarksModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("PoseLandmarks")

    Function("install") {
      PoseLandmarksPlugin.register()
    }

    // Async: closing waits for a frame that may still be in detection on the camera thread.
    AsyncFunction("release") { instanceId: Int ->
      PoseLandmarksPlugin.release(instanceId)
    }

    OnDestroy {
      PoseLandmarksPlugin.releaseAll()
    }
  }
}
