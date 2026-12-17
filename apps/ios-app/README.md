# Flash Connect — app de iPhone

Casca nativa (Capacitor 9) que abre o site https://flash-connect-zooj.netlify.app.
Tudo que for publicado no site (merge na `main` → Netlify) aparece no app na hora,
sem mandar versão nova para a Apple. Só é preciso um build novo quando mudar algo
nativo (ícone, permissões, plugins, push nativo).

## Requisitos no Mac
- Xcode atualizado (App Store), aberto uma vez para instalar os componentes.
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
- Só iPhone, só retrato.
- Permissões: câmera (códigos de barras, IMEI, fotos de produto/nota) e fotos.
- Sem internet: mostra `www/offline.html`.
