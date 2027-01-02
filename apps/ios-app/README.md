# Flash Connect — app de iPhone

Casca nativa (Capacitor 9) que abre o site https://flash-connect-zooj.netlify.app.
Tudo que for publicado no site (merge na `main` → Netlify) aparece no app na hora,
sem mandar versão nova para a Apple. Só é preciso um build novo quando mudar algo
nativo (ícone, permissões, plugins, push nativo).

## Requisitos no Mac
- Xcode 27 ou mais novo (App Store), aberto uma vez para instalar os componentes.
  Precisa de macOS 26.6+ e Mac com chip Apple. A partir de abril de 2027 a Apple só aceita builds com o SDK do iOS 27.
- Pasta do projeto num caminho sem espaço no fim do nome (ex.: `~/flash-connect`).
- Node.js 24 ou mais novo.
- Conta Apple Developer logada no Xcode (Xcode › Settings › Accounts).

## Gerar e enviar para o TestFlight
```bash
cd apps/ios-app
npm ci
npx cap sync ios
npx cap open ios        # abre o Xcode
```
No Xcode:
1. Alvo **App** › Signing & Capabilities: marque *Automatically manage signing* e escolha o Team.
2. Destino **Any iOS Device (arm64)**.
3. Product › **Archive** › Distribute App › **App Store Connect** › Upload.
4. Em App Store Connect › TestFlight, adicione os testadores internos.

A cada envio novo, aumente o **Build** (CURRENT_PROJECT_VERSION) em General.

## Dados
- Bundle ID: `com.flashop.flashconnect`
- Só iPhone, só retrato, iOS 17 ou mais novo (builds do Xcode 27 travam ao abrir no iOS 16).
- Permissões: câmera (códigos de barras, IMEI, fotos de produto/nota) e fotos.
- Sem internet: mostra `www/offline.html`.
