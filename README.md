# Flash Connect

Central de gestão da Flashop: integra Tenfront, Deep CRM, Pedroza Gestão, Facilist e o Simulador Móbile numa interface única (PWA), com um agente no Mac Mini para as operações de escrita.

> Fase 1 (fundação). Sem o Supabase configurado, o app abre em **modo demonstração**: todos os números são fictícios e aparecem com o selo "Dados de demonstração".

## Estrutura

```
apps/web/          PWA (React, TypeScript, Vite, Tailwind, componentes no estilo shadcn, Lucide, Recharts)
apps/agent/        Flash Connect Agent (Mac Mini)
supabase/migrations/  banco: tabelas, RLS, funções (validadas em Postgres 16)
supabase/functions/   Edge Functions: agent-gateway, integration-test
docs/              arquitetura, decisões, implantação e próximos passos
```

## Rodar o app

```bash
cd apps/web
npm install
cp .env.example .env   # opcional: sem isso abre em modo demonstração
npm run dev
```

## Documentação

- [Decisões técnicas](docs/decisoes.md)
- [Implantação](docs/implantacao.md)
- [Próximos passos](docs/proximos-passos.md)

## Publicação
O app é publicado no Netlify a cada envio para a branch `main` (https://flash-connect-zooj.netlify.app). Detalhes em `docs/implantacao.md`.
