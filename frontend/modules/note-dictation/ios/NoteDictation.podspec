Pod::Spec.new do |s|
  s.name           = 'NoteDictation'
  s.version        = '0.1.0'
  s.summary        = 'Speaking a note in Noeul'
  s.description    = 'Speech recognition by the phone, for dictating notes.'
  s.author         = 'Noeul'
  s.homepage       = 'https://noeul.app'
  s.license        = { :type => 'Proprietary' }
  s.platforms      = { :ios => '15.1' }
  s.source         = { :git => '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'
  s.frameworks = 'Speech', 'AVFoundation'

  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
    'SWIFT_COMPILATION_MODE' => 'wholemodule'
  }

  s.source_files = '**/*.{h,m,swift}'
end
