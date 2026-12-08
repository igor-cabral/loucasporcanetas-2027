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

## Pagamento online (Mercado Pago)

Checkout Pro com a API de Orders. O cliente paga **as etiquetas**; a taxa de entrega é cobrada depois.

1. **Supabase > SQL Editor:** rode `supabase/03_mercadopago.sql`.
2. **Mercado Pago > Suas integrações:** crie a aplicação (Checkout Pro) na conta da loja.
3. **Supabase > Edge Functions > Secrets:** cadastre
   - `MP_ACCESS_TOKEN` (comece com o de **teste**)
   - `SITE_URL` (endereço do site, ex.: `https://seusite.com.br`)
   - `MP_WEBHOOK_SECRET` (aparece no passo 5)
4. Publique as funções, na pasta do projeto:
   ```bash
   npx supabase login
   npx supabase functions deploy --project-ref afwanzwsqdwdjjajazld --use-api
   ```
5. **Mercado Pago > Webhooks > Configurar notificações:** URL
   `https://afwanzwsqdwdjjajazld.supabase.co/functions/v1/mp-webhook`, evento **Order**.
   Configure nos modos teste e produção e copie a chave secreta para `MP_WEBHOOK_SECRET`.
6. No painel, em **Ajustes**, marque **Cobrar online no pedido**.
7. Teste com uma conta de teste de comprador. Depois troque o token e a chave pelos de produção.

O Access Token e a chave do webhook ficam **somente** nos Secrets. Nunca no código ou no GitHub.

## Como funciona
- **Preço:** por folha (etiqueta) ou por kit. As opções de quantidade são editáveis em cada produto.
- **Pedidos antigos:** guardam nome, tamanho e preço do momento da reserva.
- **Status:** Novo → Cobrado → Pago → Em produção → Pronto → Entregue (ou Cancelado).
- **Produção:** mostra itens de pedidos Pagos ou Em produção; marque "Feito" ao imprimir.
- **Entrega:** lance a taxa no pedido antes de clicar em "Cobrar no WhatsApp".
- O mesmo WhatsApp pode fazer até 5 pedidos por hora.
- Fotos retiradas ou excluídas continuam no Storage (bucket `fotos`); apague por lá se precisar de espaço.
