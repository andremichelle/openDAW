# Change Log

All notable changes to this project will be documented in this file.
See [Conventional Commits](https://conventionalcommits.org) for commit guidelines.

## [0.1.15](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.1.14...@opendaw/studio-sdk@0.1.15) (2026-12-31)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.1.14](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.1.13...@opendaw/studio-sdk@0.1.14) (2026-12-30)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.1.13](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.1.12...@opendaw/studio-sdk@0.1.13) (2026-12-29)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.1.12](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.1.11...@opendaw/studio-sdk@0.1.12) (2026-12-29)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.1.11](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.1.10...@opendaw/studio-sdk@0.1.11) (2026-12-23)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.1.10](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.1.9...@opendaw/studio-sdk@0.1.10) (2026-12-21)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.1.9](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.1.8...@opendaw/studio-sdk@0.1.9) (2026-12-18)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.1.8](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.1.7...@opendaw/studio-sdk@0.1.8) (2026-12-17)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.1.7](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.1.6...@opendaw/studio-sdk@0.1.7) (2026-12-16)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.1.6](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.1.5...@opendaw/studio-sdk@0.1.6) (2026-12-16)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.1.5](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.1.4...@opendaw/studio-sdk@0.1.5) (2026-12-16)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.1.4](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.1.3...@opendaw/studio-sdk@0.1.4) (2026-12-11)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.1.3](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.1.2...@opendaw/studio-sdk@0.1.3) (2026-12-10)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.1.2](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.1.1...@opendaw/studio-sdk@0.1.2) (2026-12-10)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.1.1](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.1.0...@opendaw/studio-sdk@0.1.1) (2026-12-09)

### Bug Fixes

- links to the plugin docs point to dev.opendaw.studio, where the plugin system is deployed ([644a7f6](https://github.com/andremichelle/opendaw/commit/644a7f601c84d175d0fbb1b29e26712b47fa1c9c))

# [0.1.0](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.192...@opendaw/studio-sdk@0.1.0) (2026-12-09)

### Features

- **sdk:** the stock devices are plugins, MIGRATION.md and README.md name 0.1.0 ([3447871](https://github.com/andremichelle/opendaw/commit/3447871d7b1c5f0a662989c0b534cc895e322f1f))

### BREAKING CHANGES

- **sdk:** Every stock device is a plugin now, in the same format as a third-party plugin. Its generated box class and adapter class are removed (142 box exports, 88 adapter exports). Fields are read and written by name with `DeviceFields.typed` and `PluginBoxes.fieldAt`, parameters come from `SchemaParameters` on `PluginAudioEffectAdapter`, `PluginMidiEffectAdapter` and `PluginInstrumentAdapter`, devices are told apart by `box.name`, and manual links come from `PluginCatalogue`. `InstrumentFactories.Sorted` is `InstrumentFactories.sorted()`, `PlayfieldPads` and `migrateAutomation` changed their signatures. Projects, presets and automation load unchanged. [MIGRATION.md](https://github.com/andremichelle/openDAW/blob/main/packages/studio/sdk/MIGRATION.md) lists every removed export and what replaces it.

## [0.0.192](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.191...@opendaw/studio-sdk@0.0.192) (2026-11-30)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.191](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.190...@opendaw/studio-sdk@0.0.191) (2026-11-30)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.190](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.189...@opendaw/studio-sdk@0.0.190) (2026-11-30)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.189](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.188...@opendaw/studio-sdk@0.0.189) (2026-11-20)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.188](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.187...@opendaw/studio-sdk@0.0.188) (2026-11-18)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.187](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.186...@opendaw/studio-sdk@0.0.187) (2026-11-18)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.186](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.185...@opendaw/studio-sdk@0.0.186) (2026-11-18)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.185](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.184...@opendaw/studio-sdk@0.0.185) (2026-11-17)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.184](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.183...@opendaw/studio-sdk@0.0.184) (2026-11-10)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.183](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.182...@opendaw/studio-sdk@0.0.183) (2026-11-09)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.182](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.181...@opendaw/studio-sdk@0.0.182) (2026-11-06)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.181](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.180...@opendaw/studio-sdk@0.0.181) (2026-11-03)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.180](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.179...@opendaw/studio-sdk@0.0.180) (2026-10-30)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.179](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.178...@opendaw/studio-sdk@0.0.179) (2026-10-29)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.178](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.177...@opendaw/studio-sdk@0.0.178) (2026-10-29)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.177](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.176...@opendaw/studio-sdk@0.0.177) (2026-10-22)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.176](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.175...@opendaw/studio-sdk@0.0.176) (2026-10-20)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.175](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.174...@opendaw/studio-sdk@0.0.175) (2026-10-19)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.174](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.173...@opendaw/studio-sdk@0.0.174) (2026-10-09)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.173](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.172...@opendaw/studio-sdk@0.0.173) (2026-09-30)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.172](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.171...@opendaw/studio-sdk@0.0.172) (2026-09-18)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.171](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.170...@opendaw/studio-sdk@0.0.171) (2026-09-14)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.170](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.169...@opendaw/studio-sdk@0.0.170) (2026-08-26)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.169](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.168...@opendaw/studio-sdk@0.0.169) (2026-08-24)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.168](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.167...@opendaw/studio-sdk@0.0.168) (2026-08-17)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.167](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.165...@opendaw/studio-sdk@0.0.167) (2026-08-11)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.165](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.164...@opendaw/studio-sdk@0.0.165) (2026-08-05)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.164](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.163...@opendaw/studio-sdk@0.0.164) (2026-08-03)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.163](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.162...@opendaw/studio-sdk@0.0.163) (2026-07-29)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.162](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.161...@opendaw/studio-sdk@0.0.162) (2026-07-23)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.161](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.160...@opendaw/studio-sdk@0.0.161) (2026-07-22)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.160](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.159...@opendaw/studio-sdk@0.0.160) (2026-07-16)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.159](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.158...@opendaw/studio-sdk@0.0.159) (2026-07-15)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.158](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.157...@opendaw/studio-sdk@0.0.158) (2026-07-14)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.157](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.156...@opendaw/studio-sdk@0.0.157) (2026-07-07)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.156](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.155...@opendaw/studio-sdk@0.0.156) (2026-06-29)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.155](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.154...@opendaw/studio-sdk@0.0.155) (2026-06-23)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.154](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.153...@opendaw/studio-sdk@0.0.154) (2026-06-05)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.153](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.152...@opendaw/studio-sdk@0.0.153) (2026-06-05)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.152](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.151...@opendaw/studio-sdk@0.0.152) (2026-06-03)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.151](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.150...@opendaw/studio-sdk@0.0.151) (2026-06-03)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.150](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.149...@opendaw/studio-sdk@0.0.150) (2026-05-22)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.149](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.148...@opendaw/studio-sdk@0.0.149) (2026-05-22)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.148](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.147...@opendaw/studio-sdk@0.0.148) (2026-05-22)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.147](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.146...@opendaw/studio-sdk@0.0.147) (2026-05-18)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.146](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.145...@opendaw/studio-sdk@0.0.146) (2026-05-15)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.145](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.144...@opendaw/studio-sdk@0.0.145) (2026-05-14)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.144](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.143...@opendaw/studio-sdk@0.0.144) (2026-05-14)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.143](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.142...@opendaw/studio-sdk@0.0.143) (2026-05-14)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.142](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.141...@opendaw/studio-sdk@0.0.142) (2026-05-13)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.141](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.140...@opendaw/studio-sdk@0.0.141) (2026-05-13)

**Note:** Version bump only for package @opendaw/studio-sdk

## 0.0.140 (2026-05-11)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.139](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.138...@opendaw/studio-sdk@0.0.139) (2026-05-04)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.138](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.137...@opendaw/studio-sdk@0.0.138) (2026-04-30)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.137](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.136...@opendaw/studio-sdk@0.0.137) (2026-04-29)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.136](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.135...@opendaw/studio-sdk@0.0.136) (2026-04-26)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.135](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.134...@opendaw/studio-sdk@0.0.135) (2026-04-22)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.134](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.133...@opendaw/studio-sdk@0.0.134) (2026-04-22)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.133](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.132...@opendaw/studio-sdk@0.0.133) (2026-04-15)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.132](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.131...@opendaw/studio-sdk@0.0.132) (2026-04-01)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.131](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.130...@opendaw/studio-sdk@0.0.131) (2026-04-01)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.130](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.129...@opendaw/studio-sdk@0.0.130) (2026-04-01)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.129](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.128...@opendaw/studio-sdk@0.0.129) (2026-03-27)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.128](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.127...@opendaw/studio-sdk@0.0.128) (2026-03-12)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.127](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.126...@opendaw/studio-sdk@0.0.127) (2026-03-12)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.126](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.125...@opendaw/studio-sdk@0.0.126) (2026-03-11)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.125](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.124...@opendaw/studio-sdk@0.0.125) (2026-03-11)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.124](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.123...@opendaw/studio-sdk@0.0.124) (2026-03-10)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.123](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.122...@opendaw/studio-sdk@0.0.123) (2026-03-07)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.122](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.121...@opendaw/studio-sdk@0.0.122) (2026-03-06)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.121](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.120...@opendaw/studio-sdk@0.0.121) (2026-03-04)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.120](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.119...@opendaw/studio-sdk@0.0.120) (2026-03-04)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.119](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.118...@opendaw/studio-sdk@0.0.119) (2026-03-03)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.118](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.117...@opendaw/studio-sdk@0.0.118) (2026-03-03)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.117](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.116...@opendaw/studio-sdk@0.0.117) (2026-03-03)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.116](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.115...@opendaw/studio-sdk@0.0.116) (2026-03-03)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.115](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.114...@opendaw/studio-sdk@0.0.115) (2026-03-02)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.114](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.113...@opendaw/studio-sdk@0.0.114) (2026-03-02)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.113](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.112...@opendaw/studio-sdk@0.0.113) (2026-02-25)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.112](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.111...@opendaw/studio-sdk@0.0.112) (2026-02-19)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.111](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.110...@opendaw/studio-sdk@0.0.111) (2026-02-19)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.110](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.109...@opendaw/studio-sdk@0.0.110) (2026-02-18)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.109](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.108...@opendaw/studio-sdk@0.0.109) (2026-02-18)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.108](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.107...@opendaw/studio-sdk@0.0.108) (2026-02-16)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.107](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.106...@opendaw/studio-sdk@0.0.107) (2026-02-14)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.106](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.105...@opendaw/studio-sdk@0.0.106) (2026-02-13)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.105](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.104...@opendaw/studio-sdk@0.0.105) (2026-02-13)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.104](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.103...@opendaw/studio-sdk@0.0.104) (2026-02-12)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.103](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.102...@opendaw/studio-sdk@0.0.103) (2026-02-06)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.102](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.101...@opendaw/studio-sdk@0.0.102) (2026-02-03)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.101](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.100...@opendaw/studio-sdk@0.0.101) (2026-01-27)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.100](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.99...@opendaw/studio-sdk@0.0.100) (2026-01-23)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.99](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.98...@opendaw/studio-sdk@0.0.99) (2026-01-22)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.98](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.97...@opendaw/studio-sdk@0.0.98) (2026-01-22)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.97](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.96...@opendaw/studio-sdk@0.0.97) (2026-01-20)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.96](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.95...@opendaw/studio-sdk@0.0.96) (2026-01-20)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.95](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.94...@opendaw/studio-sdk@0.0.95) (2026-01-16)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.94](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.93...@opendaw/studio-sdk@0.0.94) (2026-01-14)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.93](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.92...@opendaw/studio-sdk@0.0.93) (2026-01-13)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.92](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.91...@opendaw/studio-sdk@0.0.92) (2026-01-08)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.91](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.90...@opendaw/studio-sdk@0.0.91) (2026-01-08)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.90](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.89...@opendaw/studio-sdk@0.0.90) (2026-01-08)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.89](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.88...@opendaw/studio-sdk@0.0.89) (2026-01-08)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.88](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.87...@opendaw/studio-sdk@0.0.88) (2026-01-08)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.87](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.86...@opendaw/studio-sdk@0.0.87) (2026-01-07)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.86](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.85...@opendaw/studio-sdk@0.0.86) (2026-01-06)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.85](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.84...@opendaw/studio-sdk@0.0.85) (2025-12-28)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.84](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.83...@opendaw/studio-sdk@0.0.84) (2025-12-17)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.83](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.82...@opendaw/studio-sdk@0.0.83) (2025-12-11)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.82](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.81...@opendaw/studio-sdk@0.0.82) (2025-12-11)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.81](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.80...@opendaw/studio-sdk@0.0.81) (2025-12-10)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.80](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.79...@opendaw/studio-sdk@0.0.80) (2025-12-10)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.79](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.78...@opendaw/studio-sdk@0.0.79) (2025-12-10)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.78](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.77...@opendaw/studio-sdk@0.0.78) (2025-12-10)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.77](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.76...@opendaw/studio-sdk@0.0.77) (2025-12-10)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.76](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.75...@opendaw/studio-sdk@0.0.76) (2025-12-10)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.75](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.74...@opendaw/studio-sdk@0.0.75) (2025-12-10)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.74](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.73...@opendaw/studio-sdk@0.0.74) (2025-12-10)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.73](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.72...@opendaw/studio-sdk@0.0.73) (2025-12-10)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.72](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.71...@opendaw/studio-sdk@0.0.72) (2025-12-09)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.71](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.70...@opendaw/studio-sdk@0.0.71) (2025-12-09)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.70](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.69...@opendaw/studio-sdk@0.0.70) (2025-12-09)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.69](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.68...@opendaw/studio-sdk@0.0.69) (2025-12-09)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.68](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.67...@opendaw/studio-sdk@0.0.68) (2025-12-09)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.67](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.66...@opendaw/studio-sdk@0.0.67) (2025-12-09)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.66](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.65...@opendaw/studio-sdk@0.0.66) (2025-12-09)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.65](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.64...@opendaw/studio-sdk@0.0.65) (2025-12-08)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.64](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.63...@opendaw/studio-sdk@0.0.64) (2025-12-08)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.63](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.62...@opendaw/studio-sdk@0.0.63) (2025-12-04)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.62](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.61...@opendaw/studio-sdk@0.0.62) (2025-12-04)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.61](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.60...@opendaw/studio-sdk@0.0.61) (2025-12-04)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.60](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.59...@opendaw/studio-sdk@0.0.60) (2025-12-04)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.59](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.58...@opendaw/studio-sdk@0.0.59) (2025-11-17)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.58](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.57...@opendaw/studio-sdk@0.0.58) (2025-11-17)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.57](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.56...@opendaw/studio-sdk@0.0.57) (2025-11-17)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.56](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.55...@opendaw/studio-sdk@0.0.56) (2025-10-30)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.55](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.54...@opendaw/studio-sdk@0.0.55) (2025-10-29)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.54](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.53...@opendaw/studio-sdk@0.0.54) (2025-10-29)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.53](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.52...@opendaw/studio-sdk@0.0.53) (2025-10-28)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.52](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.51...@opendaw/studio-sdk@0.0.52) (2025-10-28)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.51](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.50...@opendaw/studio-sdk@0.0.51) (2025-10-28)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.50](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.49...@opendaw/studio-sdk@0.0.50) (2025-10-27)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.49](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.48...@opendaw/studio-sdk@0.0.49) (2025-10-27)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.48](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.47...@opendaw/studio-sdk@0.0.48) (2025-10-24)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.47](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.46...@opendaw/studio-sdk@0.0.47) (2025-10-24)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.46](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.45...@opendaw/studio-sdk@0.0.46) (2025-10-23)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.45](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.44...@opendaw/studio-sdk@0.0.45) (2025-10-21)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.44](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.43...@opendaw/studio-sdk@0.0.44) (2025-10-16)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.43](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.42...@opendaw/studio-sdk@0.0.43) (2025-10-13)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.42](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.41...@opendaw/studio-sdk@0.0.42) (2025-10-11)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.41](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.40...@opendaw/studio-sdk@0.0.41) (2025-10-07)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.40](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.39...@opendaw/studio-sdk@0.0.40) (2025-10-07)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.39](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.38...@opendaw/studio-sdk@0.0.39) (2025-10-02)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.38](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.37...@opendaw/studio-sdk@0.0.38) (2025-10-01)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.37](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.36...@opendaw/studio-sdk@0.0.37) (2025-09-24)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.36](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.35...@opendaw/studio-sdk@0.0.36) (2025-09-15)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.35](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.34...@opendaw/studio-sdk@0.0.35) (2025-09-15)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.34](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.33...@opendaw/studio-sdk@0.0.34) (2025-09-15)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.33](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.32...@opendaw/studio-sdk@0.0.33) (2025-09-15)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.32](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.31...@opendaw/studio-sdk@0.0.32) (2025-09-15)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.31](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.30...@opendaw/studio-sdk@0.0.31) (2025-09-15)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.30](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.29...@opendaw/studio-sdk@0.0.30) (2025-09-15)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.29](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.28...@opendaw/studio-sdk@0.0.29) (2025-09-15)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.28](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.27...@opendaw/studio-sdk@0.0.28) (2025-09-15)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.27](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.26...@opendaw/studio-sdk@0.0.27) (2025-09-13)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.26](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.25...@opendaw/studio-sdk@0.0.26) (2025-09-06)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.25](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.24...@opendaw/studio-sdk@0.0.25) (2025-09-04)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.24](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.23...@opendaw/studio-sdk@0.0.24) (2025-09-04)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.23](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.22...@opendaw/studio-sdk@0.0.23) (2025-08-27)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.22](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.21...@opendaw/studio-sdk@0.0.22) (2025-08-27)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.21](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.20...@opendaw/studio-sdk@0.0.21) (2025-08-27)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.20](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.19...@opendaw/studio-sdk@0.0.20) (2025-08-26)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.19](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.18...@opendaw/studio-sdk@0.0.19) (2025-07-25)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.18](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.17...@opendaw/studio-sdk@0.0.18) (2025-07-23)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.17](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.16...@opendaw/studio-sdk@0.0.17) (2025-07-22)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.16](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.15...@opendaw/studio-sdk@0.0.16) (2025-07-22)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.15](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.14...@opendaw/studio-sdk@0.0.15) (2025-07-22)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.14](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.13...@opendaw/studio-sdk@0.0.14) (2025-07-18)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.13](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.12...@opendaw/studio-sdk@0.0.13) (2025-07-17)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.12](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.11...@opendaw/studio-sdk@0.0.12) (2025-07-16)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.11](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.10...@opendaw/studio-sdk@0.0.11) (2025-07-16)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.10](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.9...@opendaw/studio-sdk@0.0.10) (2025-07-15)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.9](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.8...@opendaw/studio-sdk@0.0.9) (2025-07-15)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.8](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.7...@opendaw/studio-sdk@0.0.8) (2025-07-15)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.7](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.6...@opendaw/studio-sdk@0.0.7) (2025-07-15)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.6](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.5...@opendaw/studio-sdk@0.0.6) (2025-07-11)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.5](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.4...@opendaw/studio-sdk@0.0.5) (2025-07-11)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.4](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.3...@opendaw/studio-sdk@0.0.4) (2025-07-11)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.3](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.2...@opendaw/studio-sdk@0.0.3) (2025-07-11)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.2](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.1...@opendaw/studio-sdk@0.0.2) (2025-07-11)

**Note:** Version bump only for package @opendaw/studio-sdk

## 0.0.1 (2025-07-11)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.11](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.10...@opendaw/studio-sdk@0.0.11) (2025-07-11)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.10](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.9...@opendaw/studio-sdk@0.0.10) (2025-07-11)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.9](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.8...@opendaw/studio-sdk@0.0.9) (2025-07-11)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.8](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.7...@opendaw/studio-sdk@0.0.8) (2025-07-11)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.7](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.7...@opendaw/studio-sdk@0.0.7) (2025-07-11)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.7](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.6...@opendaw/studio-sdk@0.0.7) (2025-07-11)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.6](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.5...@opendaw/studio-sdk@0.0.6) (2025-07-11)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.5](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.4...@opendaw/studio-sdk@0.0.5) (2025-07-11)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.4](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.3...@opendaw/studio-sdk@0.0.4) (2025-07-11)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.3](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.2...@opendaw/studio-sdk@0.0.3) (2025-07-11)

**Note:** Version bump only for package @opendaw/studio-sdk

## [0.0.2](https://github.com/andremichelle/opendaw/compare/@opendaw/studio-sdk@0.0.1...@opendaw/studio-sdk@0.0.2) (2025-07-11)

**Note:** Version bump only for package @opendaw/studio-sdk

## 0.0.1 (2025-07-11)

**Note:** Version bump only for package @opendaw/studio-sdk
