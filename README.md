# Loucas por Canetas · Etiquetas Escolares 2027

Site estático (HTML, CSS e JavaScript, sem etapa de build) + Supabase.

| Endereço | O que é |
|---|---|
| `/` | Landing page |
| `/pedido` | Reserva de etiquetas |
| `/admin` | Painel (login) |

## Colocar no ar

### 1. Supabase
1. Crie um projeto **novo**.
2. Em **SQL Editor**, rode `supabase/01_instalar.sql` inteiro (uma única vez).
3. Em **Authentication > Users > Add user**, crie o usuário com "Auto Confirm User".
4. Troque o e-mail em `supabase/02_liberar_admin.sql` e rode.
5. Em **Authentication > Sign In / Providers**, desligue o cadastro de novos usuários.
   (Mesmo ligado, só quem está na tabela `admins` acessa os dados.)

### 2. Chaves
Edite `public/js/config.js` com a **Project URL** e a chave **pública** (anon/publishable).
Nunca use a chave `service_role` / `secret`.

### 3. Cloudflare
```bash
npx wrangler deploy
```
Ou conecte o repositório do GitHub em **Workers & Pages**.

### Testar no computador
```bash
npx wrangler dev
```
Abrir os arquivos com duplo clique não funciona.

## Primeiros passos no painel
1. **Ajustes:** WhatsApp, endereço da loja e prazo.
2. **Produtos:** crie o tema, envie as fotos e adicione etiquetas e kits.
3. Faça um pedido de teste e depois exclua em **Pedidos**.

## Pagamento no site (Mercado Pago)

Pix e cartão (débito ou crédito à vista) sem sair do site, com a API de Orders.
**Com o pagamento ligado, o pedido só aparece no painel depois de aprovado.**
Enquanto isso ele fica no navegador do cliente e, no banco, como rascunho escondido
(necessário para o aviso do Pix confirmar mesmo com a página fechada). Rascunhos somem após 3 dias.

1. **Supabase > SQL Editor:** rode `supabase/03_mercadopago.sql` inteiro (rode de novo se já rodou antes).
2. **Supabase > Edge Functions > Secrets:** `MP_ACCESS_TOKEN` e `MP_WEBHOOK_SECRET`.
3. Publique as funções:
   ```bash
   npx supabase functions deploy --project-ref afwanzwsqdwdjjajazld --use-api
   ```
4. **Mercado Pago > Webhooks** (modos teste e produção), evento **Order**:
   `https://afwanzwsqdwdjjajazld.supabase.co/functions/v1/mp-webhook`
5. **Mercado Pago:** cadastre uma chave Pix na conta da loja.
6. Painel do site > **Ajustes:** cole a **Public Key** e marque **Cobrar no site**.

Public Key, Access Token e webhook precisam ser do **mesmo ambiente** (todos de teste ou todos de produção).

## Como funciona
- **Preço:** por folha (etiqueta) ou por kit. As opções de quantidade são editáveis em cada produto.
- **Pedidos antigos:** guardam nome, tamanho e preço do momento da reserva.
- **Status:** Novo → Cobrado → Pago → Em produção → Pronto → Entregue (ou Cancelado).
- **Produção:** mostra itens de pedidos Pagos ou Em produção; marque "Feito" ao imprimir.
- **Entrega:** lance a taxa no pedido antes de clicar em "Cobrar no WhatsApp".
- O mesmo WhatsApp pode fazer até 5 pedidos por hora.
- Fotos retiradas ou excluídas continuam no Storage (bucket `fotos`); apague por lá se precisar de espaço.
