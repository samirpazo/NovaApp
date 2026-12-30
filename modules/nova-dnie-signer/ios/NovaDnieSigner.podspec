Pod::Spec.new do |s|
  s.name           = 'NovaDnieSigner'
  s.version        = '1.0.0'
  s.summary        = 'Native DNIe NFC PDF signer bridge for Nova App'
  s.homepage       = 'https://novacoreperu.com'
  s.license        = 'Proprietary'
  s.author         = 'Nova'
  s.source         = { :path => '.' }
  s.platform       = :ios, '16.0'
  s.swift_version  = '5.9'
  s.source_files   = '**/*.swift'
  s.frameworks     = 'CoreNFC', 'PDFKit', 'Security', 'CryptoKit'
  s.dependency 'ExpoModulesCore'
end
