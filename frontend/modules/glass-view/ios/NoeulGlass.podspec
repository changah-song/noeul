Pod::Spec.new do |s|
  s.name           = 'NoeulGlass'
  s.version        = '0.1.0'
  s.summary        = 'Glass bars and panels for Noeul'
  s.description    = 'The system glass on iOS 26, a light blur before it.'
  s.author         = 'Noeul'
  s.homepage       = 'https://noeul.app'
  s.license        = { :type => 'Proprietary' }
  s.platforms      = { :ios => '15.1' }
  s.source         = { :git => '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'

  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
    'SWIFT_COMPILATION_MODE' => 'wholemodule'
  }

  s.source_files = '**/*.{h,m,swift}'
end
