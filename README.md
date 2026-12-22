<p align="center">
  <img src="docs/icon.png" width="112" alt="Helix">
</p>

<h1 align="center">Helix</h1>

<p align="center">
  <b>Scientific data analysis, simplified.</b><br>
  A free, open-source and private alternative to GraphPad Prism for macOS and Windows.
</p>

<p align="center">
  <a href="https://www.helix-desktop.com"><img src="https://img.shields.io/badge/Discover_Helix-helix--desktop.com-2f6fde?style=for-the-badge&logo=safari&logoColor=white" alt="Discover Helix on helix-desktop.com" height="32"></a>
</p>

<p align="center">
  <a href="https://github.com/mickaphd/Helix/releases/latest"><img src="https://img.shields.io/badge/Download-Latest_version-2ea44f?style=for-the-badge&logo=github&logoColor=white" alt="Download the latest version" height="32"></a>
</p>

<p align="center">
  <a href="https://github.com/mickaphd/Helix/releases/latest"><img src="https://img.shields.io/github/v/release/mickaphd/Helix?label=Version&color=2f6fde" alt="Latest version"></a>
  <img src="https://img.shields.io/badge/macOS-13.3%2B-2f6fde?logo=apple" alt="macOS 13.3 or later">
  <img src="https://img.shields.io/badge/Windows-11_·_test_version-2f6fde?logo=data%3Aimage%2Fsvg%2Bxml%3Bbase64%2CPHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCAyNCAyNCIgZmlsbD0id2hpdGUiPjxwYXRoIGQ9Ik0wIDBoMTEuNHYxMS40SDB6TTEyLjYgMEgyNHYxMS40SDEyLjZ6TTAgMTIuNmgxMS40VjI0SDB6TTEyLjYgMTIuNkgyNFYyNEgxMi42eiIvPjwvc3ZnPg%3D%3D" alt="Windows 11: test version">
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-AGPL--3.0-2f6fde" alt="License: AGPL-3.0"></a>
  <a href="https://doi.org/10.5281/zenodo.24156418"><img src="https://img.shields.io/badge/DOI-10.5281%2Fzenodo.24156418-2f6fde" alt="DOI"></a>
</p>

<p align="center">
  <img src="docs/screenshot.png" alt="Helix: a table, its analyses and a graph" width="880">
</p>

- **Tables made for science**: column, XY, grouped, survival, contingency and more. Type, paste from Excel, or enter only the mean, SD and N.
- **The tests you need**: t tests, ANOVA, nonlinear regression (IC50, EC50), Kaplan-Meier, Cox and more, with questions that guide you to the right one.
- **Results in plain words**: the answer first, then by how much, with its 95% CI and P value.
- **Statistics you can trust**: computed by R, and checked against NIST and published data.
- **Always in sync**: change a value, and every analysis, graph and figure follows.
- **Ready to publish**: box and violin plots, volcano plots, heatmaps and multi-panel figures, exported as PDF, SVG, PNG or 600 DPI TIFF.
- **Private and open**: no account, no tracking, works offline. Your projects are plain JSON files, [fully documented](FILE-FORMAT.md).

> [!TIP]
> **Discover much more of what Helix can do on [helix-desktop.com](https://www.helix-desktop.com).**

## Install

Download the file for your computer from the **[latest release](https://github.com/mickaphd/Helix/releases/latest)**:

| Your computer | File to download |
| --- | --- |
| Mac with Apple Silicon (M1 and later) | `Helix_…_aarch64.dmg` |
| Mac with Intel | `Helix_…_x64.dmg` |
| Windows 11, installed | `Helix_…_x64-setup.exe` |
| Windows 11, portable (nothing to install) | `Helix_…_x64-portable.zip` |

**On macOS**, open the DMG and drag Helix into Applications. It is signed and notarized by Apple, and updates itself.

**On Windows 11**, this is a first test version: it isn't signed and doesn't export PDF. The official version comes with
Helix 1.2.0.

To look around first: **Help › Sample Project**.

## Build from source

On a Mac, with [Node.js](https://nodejs.org) 24+, [Rust](https://rustup.rs) and the Xcode Command Line Tools:

```bash
npm ci && npm run dev   # run Helix with live reload
npm test                # check every analysis and graph against its reference results
```

## License

[AGPL-3.0](LICENSE) · © 2026 mickaphd · Helix is free and always will be; if it saves you time,
[buy me a coffee](https://buymeacoffee.com/mickaphd) ☕

Built on [R](https://www.r-project.org), [webR](https://github.com/r-wasm/webr), [Plotly.js](https://plotly.com/javascript/),
[Tauri](https://tauri.app), [React](https://react.dev) and [Phosphor Icons](https://phosphoricons.com):
see [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).

<sup><sub>GraphPad Prism is a trademark of GraphPad Software, LLC. Helix is an independent project, not affiliated with or endorsed by GraphPad Software.</sub></sup>
