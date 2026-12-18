Pod::Spec.new do |s|
  s.name           = 'PoseLandmarks'
  s.version        = '1.0.0'
  s.summary        = 'On-device pose landmarks for VisionCamera frame processors (MediaPipe Pose Landmarker).'
  s.description    = s.summary
  s.license        = 'Apache-2.0'
  s.author         = 'Unbroken Chain'
  s.homepage       = 'https://github.com/Gangsta686/unbroken-chain'
  s.platforms      = { :ios => '15.1' }
  s.swift_version  = '5.9'
  s.source         = { git: '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'
  s.dependency 'VisionCamera'
  # Pinned: MediaPipeTasksVision 0.10.33 needs iOS 15.0, Expo SDK 54 targets 15.1.
  s.dependency 'MediaPipeTasksVision', '0.10.33'

  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
    'SWIFT_COMPILATION_MODE' => 'wholemodule'
  }

  s.source_files = 'ios/**/*.{h,m,swift}'
  # One copy of the model for Android and iOS; copied into the app bundle.
  s.resources = ['assets/pose_landmarker_lite.task']
end
