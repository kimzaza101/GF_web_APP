# Original Live2D asset inventory

Captured 2026-10-07 during P00. The original `model/` tree has not been renamed or modified. SHA-256 values identify the supplied source files; existence/hash checks do not prove SDK compatibility, rights, successful render, or motion behavior.

| Relative path | Bytes | SHA-256 |
|---|---:|---|
| `model/Expressions/01黑脸.exp3.json` | 161 | `556710D9F995B86E2357A0D84A402162185040B552568EFE44CC618D5262A813` |
| `model/Expressions/02 脸红爱心.exp3.json` | 561 | `379948733174655DA94DDFADCE51A22CB5F7351F1438177C30520EC9F37C0C7C` |
| `model/Expressions/03 生气.exp3.json` | 361 | `444EC74CCC80349C172DC10D645475A7665D7E4289BDAAC4FA1FBFE97A9B6977` |
| `model/Expressions/04 晕.exp3.json` | 561 | `D3C3619ADA41289D11063A67FB3FA2B7BE88FD597CB8028DA188785F46787054` |
| `model/Expressions/05 ＞＜.exp3.json` | 361 | `34CDCB5C2337B1EA70EE908ED53803B5CB3F4677585FB5CE02FA1257289DC84B` |
| `model/Expressions/06 0.0.exp3.json` | 361 | `4F9172E689A638B04BBA6AAB6FFCEE0C1E907FE83E1C060CB564FE850028DF07` |
| `model/Expressions/07 星星眼.exp3.json` | 461 | `06BEAD788E8F6A15ECC52F981EBBE519AE35ACEA05E9899606EFD2582CD94A9E` |
| `model/Expressions/08 流泪.exp3.json` | 461 | `A0AEE9BE066F1B3237806C3E5AD3F77C33ED52B375CD995C519E4A2B16938287` |
| `model/Expressions/10 捧心.exp3.json` | 263 | `7B51049DBB2F56B3D4A1219D809F0D90DDA5EE1F39107FFDE5E288B9520DFE94` |
| `model/Expressions/11 要饭.exp3.json` | 263 | `8C63E137F4631160E4C713E1FE2228B463DB7FDDF06DADC3ACA219B3C91976BF` |
| `model/Expressions/月卡.exp3.json` | 161 | `EBDF6CA46AB0F5328E7C32B52683D60CD38A18FD5F422D99946E63E4F3552021` |
| `model/Expressions/水印.exp3.json` | 574 | `8A7E7308F3852F0B9CBE21ECBD7F4057C264C9991417E445CFCB4397ACD24970` |
| `model/icon.png` | 274051 | `B7DDA2FA4232BA7EB2D4D271336DDEB93BEDA966A717F95CFC59973103DB8213` |
| `model/items_pinned_to_model.json` | 453 | `B104D5E1058355BB74C784F8EB3753BD6939C2794F72DEBAF219E9746FA8BEE9` |
| `model/Motions/循环动画.motion3.json` | 1389 | `FE6D19F0C6AD7ACBB522B7625F060DB5EB1D653BB02A8DC6D20678CA173B6441` |
| `model/Motions/睡觉动画.motion3.json` | 2989 | `BE119B7AEBD9927EE4EC6FB0B1A03DC8834ABDDAF77EA332684F41EA5325B0A4` |
| `model/专用vb.vbridger` | 26567 | `5C6B64A841919E4EF7EE496C7A3C10405D19A31BA122F241A273425E6159174E` |
| `model/按键设置说明.png` | 46927 | `CDF8BE852AA067501D55F80B9E95991823576CF4C1363BAE8EC4B673A32B737A` |
| `model/火花.4096/texture_00.png` | 4749647 | `83D3D8347313FF3B476242E73235A024982332AC25CECC190833D8251234359E` |
| `model/火花.4096/texture_01.png` | 4168914 | `6A19DBEE246B4088A0E44EBB479E9646454748ED4827CFA40BE064FE21881C0B` |
| `model/火花.4096/texture_02.png` | 165239 | `67580D5215D66DCD3A18734FCEBDB8299ECEC2693268587F85E85FEC73342B03` |
| `model/火花.cdi3.json` | 38262 | `F79AB10FF580932AAEF15D6EE60CA09489F83614F8B945D95B9B855437B5D05D` |
| `model/火花.moc3` | 3626368 | `46BC2EA62BDB6665AE8BE3872CEE1C2AF186DD46398EAC6F296748BA1283B0B4` |
| `model/火花.model3.json` | 427 | `5FCFB144DC8F14787ED06F057851C52C6DDDA6BABBDE6F9782AC003414A7BDA0` |
| `model/火花.physics3.json` | 170323 | `BF31B5BEDDB21A45A7577D35DCE4A773F3D2859327BCE8A01E55700511B23D24` |
| `model/火花.vtube.json` | 73181 | `5D2DB69EE9EC097090D3CED55DA2F00A0DBDB7480DB53FCE2DF26F266CF9E762` |
| `model/火花.xyplugin.json` | 91 | `D9E56D0BD21215DF54A964DBDC43F4C08D81D5374EDCFD4D45A49BD93FF47679` |
P00 historical summary: 27 files. Main model manifest: `model/火花.model3.json`; original runtime model and textures were kept at their supplied relative paths. The current tree is summarized in the P05 refresh below.

## P05 refresh (2026-10-07)

The workspace uses the English-named asset tree introduced in commit `07f4e27` (`feat(character): migrate Live2D model assets and parameter names to English`). The historical P00 table above records the earlier supplied filenames and hashes; it is not the current path map. The current model root is `model/sparks.model3.json` (Cubism manifest version 3).

- Manifest references: `sparks.moc3`, two texture PNGs, `sparks.physics3.json`, `sparks.cdi3.json`, 12 expression files, and 9 distinct motion files/groups. `npm run check:live2d:assets` passes.
- SDK: user-supplied Cubism Web SDK 5-r.5 is under `D:\GF_web_APP\CubismSdkForWeb-5-r.5`; build preparation copies model assets, shaders, and Core into ignored client assets. SDK framework/sample code and license files are vendored under `third_party/live2d/cubism-web-sdk-r5/`.
- A direct browser runtime harness rendered the actual model, loaded physics, and exercised Sleep/HappyBounce motions and `03_angry` expression. This does not prove the authenticated app route or Android WebView. See `docs/evidence/P05/report.md`.
- Static recheck (2026-10-08): `model/sparks.model3.json` declares `LipSync.Ids: ["ParamMouthOpenY"]`, and `model/sparks.cdi3.json` lists that parameter. The current working tree contains candidate wiring from `LipSyncService.mouthOpen` to the model parameter and debug controls; static inspection alone does not prove visible lip sync.
- The three-motion minimum is met. G05 is passed: authenticated app-route rendering, WebGL resource lifecycle, and Android WebView asset-failure fallback and recovery evidence are recorded in `docs/evidence/P05/report.md`. Model/SDK public-release rights remain a checklist item before public release.
