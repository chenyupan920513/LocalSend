require 'json'

package = JSON.parse(File.read(File.join(__dir__, '../package.json')))

Pod::Spec.new do |s|
  s.name           = 'LocalSendMobile'
  s.version        = package['version']
  s.summary        = package['description']
  s.description    = package['description']
  s.license        = package['license']
  s.author         = package['author']
  s.homepage       = package['homepage']
  s.source         = { :git => 'https://github.com/localsend/localsend.git', :tag => s.version }

  s.requires_arc   = true
  s.platforms      = { :ios => '15.0' }

  s.source_files   = '**/*.{h,m,swift}'

  # UniFFI generated files
  s.vendored_libraries = 'liblocalsend_core.a'
  s.source_files = 'localsend_core.swift', 'localsend_coreFFI.h', 'LocalSendMobile.swift'
  s.module_map = 'localsend_coreFFI.modulemap'

  s.dependency 'React-Core'
  s.dependency 'React-RCTBridge'

  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
    'SWIFT_COMPILATION_MODE' => 'wholemodule',
    'LIBRARY_SEARCH_PATHS' => '$(inherited) "${PODS_TARGET_SRCROOT}"'
  }
end
