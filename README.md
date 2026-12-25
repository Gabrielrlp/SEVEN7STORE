# Seven Store

Loja virtual e painel administrativo da Seven Store, feitos em Node.js, Express, EJS e MySQL.

- **Loja:** catálogo com filtros, busca, carrinho, cupom, frete, Pix e cartão, compra pelo WhatsApp, conta do cliente, trocas e avaliações.
- **Painel (`/admin`):** vendas, pedidos, produtos, estoque, categorias, marcas, banners, promoções, cupons, frete, clientes, funcionários, permissões e auditoria.

| Guia | Para quem |
| --- | --- |
| [Guia do painel](docs/PAINEL.md) | Quem cuida da loja no dia a dia |
| [Regras de negócio](docs/REGRAS.md) | Quem precisa saber como o sistema decide |
| [Modelo do banco](docs/BANCO.md) | Quem mexe no código |
| [Como testar](docs/TESTAR.md) | Quem vai conferir a loja, passo a passo |
| [Colocar no ar](docs/DEPLOY.md) | Quem instala no servidor |
| [Segurança](docs/SEGURANCA.md) | Quem cuida da proteção da loja |

## Rodar no seu computador

Você precisa do Node.js 22 ou mais novo e do MySQL 8.

1. Crie o banco e o usuário no MySQL:

```sql
CREATE DATABASE seven_store CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;
CREATE USER 'seven'@'localhost' IDENTIFIED BY 'troque-esta-senha';
GRANT ALL ON seven_store.* TO 'seven'@'localhost';
```

2. Instale as dependências:

```bash
npm ci
```

3. Copie `.env.example` para `.env` e preencha `APP_KEY`, `SESSION_SECRET` e `DB_PASSWORD`. O próprio arquivo mostra como gerar as chaves.

4. Crie as tabelas:

```bash
npm run db:migrar
```

5. Opcional: coloque produtos de exemplo, todos com “(exemplo)” no nome.

```bash
npm run db:exemplos
```

6. Crie o primeiro acesso do painel. Não existe senha padrão.

```bash
npm run admin:criar
```

7. Inicie e abra <http://localhost:3000>. O painel fica em <http://localhost:3000/admin>.

```bash
npm run dev
```

Sem chaves do Mercado Pago, o ambiente de desenvolvimento usa um **pagamento simulado**, com botões para aprovar ou recusar. Sem SMTP, os e-mails viram arquivos em `storage/emails`.

## Testes

Os testes usam um banco separado, `seven_store_test`, que é **apagado e recriado** a cada execução.

```sql
CREATE DATABASE seven_store_test;
GRANT ALL ON seven_store_test.* TO 'seven'@'localhost';
```

```bash
npm test
```

## Organização

| Pasta | O que tem |
| --- | --- |
| `src/models` | Consultas ao banco |
| `src/controllers` | O que cada página faz (`loja/` e `admin/`) |
| `src/views` | Páginas em EJS |
| `src/routes` | Endereços e a permissão exigida por cada um |
| `src/services` | Pedidos, preços, frete, pagamento, e-mail, imagens e auditoria |
| `src/middlewares` | Segurança, limites de tentativas, sessão e erros |
| `database/migrations` | Estrutura do banco, aplicada em ordem |
| `public` | CSS, JavaScript, fontes e ícones |
| `tests` | Testes de unidade e de integração |

Dinheiro é guardado em centavos inteiros. Datas são guardadas em UTC e mostradas no horário de Brasília.

## O que preencher antes de abrir a loja

O painel mostra essa lista na tela inicial enquanto faltar algo.

- WhatsApp, e-mail, endereço, horário, CNPJ, Instagram e TikTok, em **Configurações**.
- Textos das políticas de privacidade, frete e trocas.
- Marcas, produtos, fotos e regras de frete reais.
- Desconto no Pix (3%) e parcelas (6x), que hoje são valores de exemplo.
- Chaves do Mercado Pago e do e-mail, no `.env`.
