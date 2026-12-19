# Changelog

## [0.2.1](https://github.com/jishnuteegala/redirect-trace/compare/v0.2.0...v0.2.1) (2026-12-19)


### Features

* record docs, build, and ci commits in changelogs ([#27](https://github.com/jishnuteegala/redirect-trace/issues/27)) ([11feead](https://github.com/jishnuteegala/redirect-trace/commit/11feead72c2e7a105dffdabe8c01ead90f0f1b8d))


### Bug Fixes

* block private redirect targets and harden output masking ([#44](https://github.com/jishnuteegala/redirect-trace/issues/44)) ([056b1e9](https://github.com/jishnuteegala/redirect-trace/commit/056b1e95796ed7620c38ee875ed4d683a4d801ce))
* report real version; quality pass over CLI surface and docs ([#30](https://github.com/jishnuteegala/redirect-trace/issues/30)) ([68a8260](https://github.com/jishnuteegala/redirect-trace/commit/68a8260b7a38615b67e6cfcad59347b381e2b7e8))


### Performance Improvements

* **batch:** raise the default batch concurrency from 2 to 4 ([#39](https://github.com/jishnuteegala/redirect-trace/issues/39)) ([9b00ac5](https://github.com/jishnuteegala/redirect-trace/commit/9b00ac585e7b9e81da7706993de9e595b4e42a50))


### Documentation

* advance formal-verify-redirect-trace sync commit to 9b00ac5 ([#41](https://github.com/jishnuteegala/redirect-trace/issues/41)) ([eb86512](https://github.com/jishnuteegala/redirect-trace/commit/eb86512a6c579ece21c83de88405337156ec1c97))
* correct redirect-trace verification map drift ([#45](https://github.com/jishnuteegala/redirect-trace/issues/45)) ([819cc5a](https://github.com/jishnuteegala/redirect-trace/commit/819cc5acb877fd51be3e161c28b4aadc125e0452))
* cover terminal-error verification live ([#43](https://github.com/jishnuteegala/redirect-trace/issues/43)) ([1c2ebbc](https://github.com/jishnuteegala/redirect-trace/commit/1c2ebbc8e48d816c5e20f973d20bf720420ff439))
* tighten verify-redirect-trace map against live output ([#31](https://github.com/jishnuteegala/redirect-trace/issues/31)) ([363b2c0](https://github.com/jishnuteegala/redirect-trace/commit/363b2c02e864655d1267dd87fad15ef442199594))
* tighten verify-redirect-trace map precision ([#42](https://github.com/jishnuteegala/redirect-trace/issues/42)) ([1e3b4eb](https://github.com/jishnuteegala/redirect-trace/commit/1e3b4ebd6ee68845b020a7589f894f8e5ba998b1))
* tighten verify-redirect-trace map precision from weekly pass ([#40](https://github.com/jishnuteegala/redirect-trace/issues/40)) ([152e21b](https://github.com/jishnuteegala/redirect-trace/commit/152e21b73f338880262875e9fd2ba5c8ad7fc985))


### Build System

* **deps-dev:** bump vitest to 4.1.12 to clear security alerts ([#33](https://github.com/jishnuteegala/redirect-trace/issues/33)) ([4fb625b](https://github.com/jishnuteegala/redirect-trace/commit/4fb625b2aa814a30b30ffab79b86d2a9fbb4fecb))
* pin Node 24.22.2 in .node-version ([877694d](https://github.com/jishnuteegala/redirect-trace/commit/877694dc602e4a2bf3e6ff46bb0679a4b576e950))


### Continuous Integration

* cancel superseded CI runs only for pull requests ([877694d](https://github.com/jishnuteegala/redirect-trace/commit/877694dc602e4a2bf3e6ff46bb0679a4b576e950))
* compare the release build with the CI dist manifest before publishing ([#37](https://github.com/jishnuteegala/redirect-trace/issues/37)) ([3dfdec9](https://github.com/jishnuteegala/redirect-trace/commit/3dfdec93f0455c1437f9f96becb44e1493be9b94))
* publish prerelease tags to npm next and mark their release as prerelease ([877694d](https://github.com/jishnuteegala/redirect-trace/commit/877694dc602e4a2bf3e6ff46bb0679a4b576e950))
* stop rerunning checks in publish and skip versions already on npm ([#34](https://github.com/jishnuteegala/redirect-trace/issues/34)) ([877694d](https://github.com/jishnuteegala/redirect-trace/commit/877694dc602e4a2bf3e6ff46bb0679a4b576e950))
* use shared app-ci workflow ([#24](https://github.com/jishnuteegala/redirect-trace/issues/24)) ([6b47ea7](https://github.com/jishnuteegala/redirect-trace/commit/6b47ea7d42a9ba6d0d4ed5f035d9eb64854aef17))

## [0.2.0](https://github.com/jishnuteegala/redirect-trace/compare/v0.1.0...v0.2.0) (2026-08-03)


### Features

* batch mode with per-row expected destinations and polite scheduler ([#23](https://github.com/jishnuteegala/redirect-trace/issues/23)) ([65a0e60](https://github.com/jishnuteegala/redirect-trace/commit/65a0e603357d9678b30b3d9f6e9fac101a58a9e7))
* CI assertion flags with strict-default comparison and exit-code contract v2 ([#22](https://github.com/jishnuteegala/redirect-trace/issues/22)) ([5f09d30](https://github.com/jishnuteegala/redirect-trace/commit/5f09d3084b7de3e31ff39a3108015ccf5b09b63b))
* enforce Node &gt;=18 with engines field and preflight guard ([#21](https://github.com/jishnuteegala/redirect-trace/issues/21)) ([9569a5c](https://github.com/jishnuteegala/redirect-trace/commit/9569a5c60e75059b07cc0319b5cf7b1c62f2f299))


### Bug Fixes

* exclude component from release tags ([#12](https://github.com/jishnuteegala/redirect-trace/issues/12)) ([2fa543d](https://github.com/jishnuteegala/redirect-trace/commit/2fa543d09c0fd181e2a61fcd3873d02ea6fbc268))
* use node 24 and pinned npm 12.0.1 in publish job ([#14](https://github.com/jishnuteegala/redirect-trace/issues/14)) ([702109e](https://github.com/jishnuteegala/redirect-trace/commit/702109e6fe697a1b48c4132f68bd7814fa7281e8))

## 0.1.0 (2026-08-01)


### Features

* param diff, risk flags, masking, exit contract, and markdown/json renderers ([#7](https://github.com/jishnuteegala/redirect-trace/issues/7)) ([ebce445](https://github.com/jishnuteegala/redirect-trace/commit/ebce4457ef8ea6b4dde9b554d5e5e91f2e76d0a8)), closes [#3](https://github.com/jishnuteegala/redirect-trace/issues/3)
* redirect tracing engine with hop-safe requests and exit-code contract ([#5](https://github.com/jishnuteegala/redirect-trace/issues/5)) ([6376f69](https://github.com/jishnuteegala/redirect-trace/commit/6376f6995218a8f7e2e18bc1cd95af2e6f296d59))
* release automation, npm publishing, and full documentation ([#9](https://github.com/jishnuteegala/redirect-trace/issues/9)) ([76ec71a](https://github.com/jishnuteegala/redirect-trace/commit/76ec71a64f6bb83c6879327357f458db629911f6)), closes [#4](https://github.com/jishnuteegala/redirect-trace/issues/4) [#1](https://github.com/jishnuteegala/redirect-trace/issues/1)


### Bug Fixes

* add repository field for npm provenance validation ([#11](https://github.com/jishnuteegala/redirect-trace/issues/11)) ([52e0883](https://github.com/jishnuteegala/redirect-trace/commit/52e08831a2ee3b33fa43c1ad1bb554552ecf3ba8))
