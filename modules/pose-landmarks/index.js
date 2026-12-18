// Pose detection on the device: a VisionCamera frame processor plugin backed by MediaPipe Pose
// Landmarker (lite model, CPU). Frames never leave the phone; nothing is recorded or stored.
//
// The plugin returns, per frame, { t, w, h, mirrored, landmarks?, error? }:
//   t          frame time in ms, strictly increasing; a camera switch or a pause shows as a gap of 1 s
//              at most, so the time away never counts as exercise time;
//   w, h       size of the frame turned upright (portrait) in pixels;
//   mirrored   true when the camera already mirrored the frame (VisionCamera's frame.isMirrored);
//   landmarks  33 × [x, y, z, visibility] flattened, BlazePose order, x and y normalized 0..1 in the
//              upright frame (mirrored only if `mirrored`); absent when nobody is in frame;
//   error      'model' (the detector could not start) or 'pixel_format'; transient errors drop the frame.

import { requireOptionalNativeModule } from 'expo';

const Native = requireOptionalNativeModule('PoseLandmarks');

export const POSE_PLUGIN_NAME = 'poseLandmarks';
export const LANDMARK_COUNT = 33;
export const VALUES_PER_LANDMARK = 4;

/** True in builds that contain the native code (not in Expo Go or an APK built before it was added). */
export const isPoseDetectionAvailable = Native != null;

/** Registers the frame processor plugin with VisionCamera. Safe to call more than once. */
export function installPoseLandmarksPlugin() {
  return Native ? Native.install() === true : false;
}

let nextInstanceId = 1;

/** A new id for one plugin instance, so that releasing it never touches a newer one. */
export function newPoseInstanceId() {
  const id = nextInstanceId;
  nextInstanceId += 1;
  return id;
}

/** Closes the detector of one plugin instance and frees its native memory. */
export function releasePoseDetector(instanceId) {
  if (!Native) return Promise.resolve();
  return Native.release(instanceId).catch(() => {});
}
