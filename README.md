<p align="center">
  <img src="docs/icon.png" width="112" alt="SmartHouse3D icon">
</p>

<h1 align="center">SmartHouse3D</h1>

<p align="center">
  Control your smart home from a live 3D model in the Windows system tray — supporting Wi-Fi, IR/RF &amp; DIY devices<br>
  (Smart Life / Tuya, Home Assistant, and Philips Hue).
</p>

<p align="center">
  <em>Controle sua casa inteligente por um modelo 3D ao vivo na bandeja do Windows — com suporte a dispositivos Wi-Fi, IR/RF e DIY.</em>
</p>

<p align="center">
  <a href="#english"><b>English</b></a> &nbsp;·&nbsp;
  <a href="#português"><b>Português</b></a> &nbsp;·&nbsp;
  <a href="#build-it-yourself"><b>Build</b></a> &nbsp;·&nbsp;
  <a href="#credits--license"><b>License (MIT)</b></a>
</p>

---

## English

**SmartHouse3D** is a lightweight Windows application that lives in your system tray, taskbar, top screen island, and desktop widget, turning your home or room into an interactive live 3D model.

Built as an extended fork of [0xProbabillity/house-control-windows](https://github.com/0xProbabillity/house-control-windows) (MIT License), it goes beyond native lights and split ACs to bring non-smart and DIY hardware into the same 3D control panel:

### What's new in SmartHouse3D
- **IR/RF & DIY Device Support via Smart Life Tap-to-Run:** Integrates non-smart appliances controlled through universal IR/RF blasters (such as Tuya `wnykq`, `infrared_diy`, and `rf_fan_light`) directly with your existing Smart Life QR sign-in — no paid Tuya developer subscription required.
- **Window Air Conditioner (`style: "window"`):** Dedicated 3D window AC model embedded in the wall with animated airflow, plus DIY IR/RF button mapping (`Power`, `Temp +`, `Temp -`, `Mode`, `Fan`) and local state tracking.
- **Ceiling Fan (`fans`) with 1 or more Smart Bulbs:** Animated 3D ceiling fan with smooth speed ramp, ventilation/exhaust direction, speed level tracking (`1..N`), and support for attaching 1 or more real smart bulbs whose live RGB/Kelvin color illuminates the fan's central dome.
- **Universal IR/RF / DIY Remote (`remotes`):** Compact 3D IR/RF puck plus a full remote-control sheet with Power tracking, configurable level tracker (`-` / `+` stepper and slider with unit/range), custom button grid, and a **"Adjust state without sending IR/RF"** calibration toggle.
- **Expanded 3D Furniture & 2D Grid Resizing:** Includes single bed, customizable wall picture frame (upload your own image right in the editor), L-shaped wardrobe, stacked dual-monitor desk setup, gaming desk, pegboard, roller curtain/blind, wall shelf, mirror, and beanbag — plus interactive corner resize handles for all furniture directly on the 2D floor plan.
- **Bilingual Interface (`en` / `pt-BR`):** Full English and Brazilian Portuguese localization across Settings, Tray Panel, Island/Widget, Editor, Windows Tray Menu, and Jump List, switchable live in **Settings → General → Language**.

---

## Português

**SmartHouse3D** é uma aplicação leve para Windows que fica na bandeja do sistema (*system tray*), barra de tarefas, ilha superior e widget na área de trabalho, transformando sua casa ou quarto em um modelo 3D interativo em tempo real.

Criado como um fork estendido de [0xProbabillity/house-control-windows](https://github.com/0xProbabillity/house-control-windows) (Licença MIT), o projeto amplia o suporte além de lâmpadas e ar-condicionado split para integrar também aparelhos comuns e controles universais IR/RF/DIY no mesmo painel:

### Novidades do SmartHouse3D
- **Suporte a IR/RF e dispositivos DIY via cenas *Tap-to-Run* do Smart Life:** Controle aparelhos comuns ligados a blasters universais IR/RF (como hubs Tuya `wnykq`, `infrared_diy` e `rf_fan_light`) usando apenas o login por QR Code do Smart Life — sem precisar de projeto pago na Tuya Cloud.
- **Ar-condicionado de janela (`style: "window"`):** Modelo 3D próprio embutido na parede com fluxo de ar animado e mapeamento de botões IR/RF DIY (`Liga/Desliga`, `Temp +`, `Temp -`, `Modo`, `Fan`) com rastreamento local de estado.
- **Ventilador de teto (`fans`) com 1 ou mais lâmpadas smart:** Ventilador 3D animado com velocidades rastreadas (`1..N`), modo ventilação/exaustor e possibilidade de vincular 1 ou mais lâmpadas smart (Wi-Fi/Zigbee/Hue) que acendem o globo do ventilador na cor e brilho reais.
- **Controle Universal IR/RF / DIY (`remotes`):** Modelo 3D de hub IR/RF e painel completo de controle remoto com botão Power, barra de nível rastreada (`-` / `+` e slider configurável), grade de botões customizados e switch **"Ajustar estado sem enviar IR/RF"** para calibrar o estado se alguém usar o controle físico.
- **Novos móveis 3D e redimensionamento no grid 2D:** Cama de solteiro, quadro de parede com upload da sua própria imagem, armário em L, mesa setup com monitores empilhados, mesa gamer, pegboard com controles, cortina/persiana rolô, prateleira, espelho e puff — todos redimensionáveis diretamente pela alça de canto no editor 2D.
- **Interface bilíngue (`pt-BR` / `en`):** Tradução completa em Português (Brasil) e Inglês no painel, editor, configurações, ilha/widget e menu do System Tray, com troca instantânea em **Configurações → Geral → Idioma**.

---

## Build it yourself

Requirements:
- **.NET 8+ SDK** (tested with .NET 9 SDK targeting `net8.0-windows`)
- **Node.js 20.19+**
- **Microsoft Edge WebView2 Runtime** (pre-installed on Windows 11 and updated Windows 10)

```powershell
# 1. Build the web UI
cd web
npm ci
npm run build
cd ..

# 2. Run unit tests
dotnet test tests\HouseControl.Core.Tests -c Release

# 3. Build the Windows app
dotnet build src\HouseControl -c Debug

# Or create a portable x64 release .zip
powershell -ExecutionPolicy Bypass -File scripts\build.ps1 -Arch x64 -SkipInstaller
```

### Architecture
- `src/HouseControl` — Native C# (.NET 8, Win32/WinForms, DirectComposition, WebView2) Windows shell (tray icon, flyout panel, top island, desktop widget, global hotkey, settings).
- `src/HouseControl.Core` — Smart home integrations (Smart Life/Tuya + Tap-to-Run scenes, Home Assistant REST/WebSocket, Philips Hue, local sync, AI gateway).
- `web/` — Interactive Three.js 3D viewer, tray panel UI, island/widget UI, 2D/3D editor, and settings UI built with Vite.

---

## Credits & License

- **SmartHouse3D** is maintained by [Rafael Lannes](https://github.com/rafael-lannes) and is forked from [0xProbabillity/house-control-windows](https://github.com/0xProbabillity/house-control-windows) by **0xProbability**.
- Licensed under the **MIT License** — see [LICENSE](LICENSE) for details.
- Not affiliated with Tuya, Smart Life, Home Assistant, or Signify (Philips Hue).
