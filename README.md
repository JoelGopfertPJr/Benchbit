# BenchBit

Plataforma multiempresa para planear, executar e documentar testes de sistemas de gestão (ERP, CRM) e aplicações web.

## Stack

- **Frontend:** React 19 + TypeScript + Vite, React Router, i18next (português e inglês)
- **Backend / Base de dados / Autenticação:** Supabase (Postgres com RLS por empresa)
- **Deploy:** Netlify (`netlify.toml`)

## Estado

Passo 1 do MVP (fundações multiempresa):

- Login e registo por email e palavra-passe; criação da empresa no primeiro acesso.
- Perfis: Administrador, Gestor de testes, Testador, Leitor.
- Menu lateral em árvore: Projeto de Testes > Ciclo > Cenário (Ciclo e Cenário opcionais).
- Criar, editar e apagar projetos, ciclos e cenários (Administrador e Gestor de testes).
- Interface em português e inglês.

## Desenvolvimento local

```bash
npm install
cp .env.example .env   # preencher VITE_SUPABASE_PUBLISHABLE_KEY
npm run dev
```

## Base de dados

As migrações estão em `supabase/migrations/` e já foram aplicadas ao projeto Supabase `benchbit`.
Cada tabela tem `org_id` e políticas RLS: membros leem os dados da sua empresa; só Administradores e Gestores de testes alteram a estrutura.

## Licença

Distribuído sob a licença MIT. Ver [LICENSE](LICENSE).
