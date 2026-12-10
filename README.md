<p align="center">
  <img src="docs/icon.png" width="112" alt="Helix">
</p>

<h1 align="center">Helix</h1>

<p align="center">
  <b>Scientific data analysis, simplified.</b><br>
  A free, open-source and private alternative to GraphPad Prism for macOS.
</p>

<p align="center">
  <a href="https://www.helix-desktop.com"><img src="https://img.shields.io/badge/helix--desktop.com-Discover_Helix-2f6fde?style=for-the-badge&logo=safari&logoColor=white" alt="Discover Helix on helix-desktop.com" height="40"></a>
  &nbsp;
  <a href="https://github.com/mickaphd/Helix/releases/latest"><img src="https://img.shields.io/badge/Download-for_Mac-2ea44f?style=for-the-badge&logo=apple&logoColor=white" alt="Download for Mac" height="40"></a>
</p>

<p align="center">
  <a href="https://github.com/mickaphd/Helix/releases/latest"><img src="https://img.shields.io/github/v/release/mickaphd/Helix?label=version&color=2f6fde" alt="Latest version"></a>
  <img src="https://img.shields.io/badge/macOS-13.3%2B-555?logo=apple" alt="macOS 13.3 or later">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-AGPL--3.0-555" alt="License: AGPL-3.0"></a>
  <a href="https://doi.org/10.5281/zenodo.24156418"><img src="https://zenodo.org/badge/DOI/10.5281/zenodo.24156418.svg" alt="DOI"></a>
</p>

<p align="center">
  <img src="docs/screenshot.png" alt="Helix: a table, its analyses and a graph" width="880">
</p>

- **Tables made for science**: column, grouped, XY, survival, contingency and more, typed or pasted from Excel.
- **Trusted statistics**: every result is computed by R and checked against NIST and published data.
- **Guided analyses**: Helix asks the right questions and picks the test that fits.
- **Always in sync**: change a value, and every analysis, graph and figure updates at once.
- **Publication-ready**: graphs and multi-panel figures, exported as PDF, SVG, PNG or 600 DPI TIFF.
- **Open file format**: a `.hlx` project is plain JSON, [fully documented](FILE-FORMAT.md), never locked in.
- **Private by design**: no account, no tracking, your data stay on your Mac.

> [!TIP]
> **Discover much more of what Helix can do on [helix-desktop.com](https://www.helix-desktop.com).**

## Install

Download the DMG for your Mac from the **[latest release](https://github.com/mickaphd/Helix/releases/latest)**
(`aarch64` for Apple Silicon, `x64` for Intel) and drag Helix into Applications. It is signed and notarized by
Apple, and updates itself. To look around first: **Help › Sample Project**.

## Build from source

With [Node.js](https://nodejs.org) 24+, [Rust](https://rustup.rs) and the Xcode Command Line Tools:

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

---

<p align="center"><sup><sub>GraphPad Prism is a trademark of GraphPad Software, LLC. Helix is an independent project, not affiliated with or endorsed by GraphPad Software.</sub></sup></p>
