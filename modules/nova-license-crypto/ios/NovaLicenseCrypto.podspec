Pod::Spec.new do |s|
  s.name = 'NovaLicenseCrypto'
  s.version = '1.0.0'
  s.summary = 'Device-bound Nova license signatures'
  s.description = 'P-256 device keys and signed license verification using platform security APIs.'
  s.license = { :type => 'Proprietary' }
  s.author = 'Nova'
  s.homepage = 'https://novacore-digital.tech'
  s.platforms = { :ios => '16.0' }
  s.source = { :git => '' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.source_files = '**/*.{h,m,mm,swift}'
  s.swift_version = '5.9'
end
