import ExpoModulesCore

/// JS entry points of the pose plugin: register it with VisionCamera, free a detector.
public class PoseLandmarksModule: Module {
  public func definition() -> ModuleDefinition {
    Name("PoseLandmarks")

    Function("install") { () -> Bool in
      return PoseLandmarksPlugin.register()
    }

    // Async: releasing waits for a frame that may still be in detection on the camera queue.
    AsyncFunction("release") { (instanceId: Int) in
      PoseLandmarksPlugin.release(instanceId: instanceId)
    }

    OnDestroy {
      PoseLandmarksPlugin.releaseAll()
    }
  }
}
