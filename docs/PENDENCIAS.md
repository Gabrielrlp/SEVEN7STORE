# O que falta configurar

## Antes do deploy

**Decidir e contratar**

- [ ] Onde o site vai ficar (servidor) e o domínio, como `sevenstore.com.br`.
- [ ] Um serviço de envio de e-mail (SMTP) no nome do domínio.
- [ ] A conta do Mercado Pago da empresa, verificada e com chave Pix.
- [ ] Se vai usar o Melhor Envio para calcular os Correios.

**Reunir os dados da loja**

- [ ] WhatsApp, e-mail, endereço, horário, razão social e CNPJ.
- [ ] Links do Instagram e do TikTok, e o link do mapa.
- [ ] Marcas, produtos, fotos, pesos e medidas dos pacotes.
- [ ] Valor da entrega em Uberlândia e, sem Melhor Envio, os valores por estado.
- [ ] Desconto no Pix e número de parcelas. Os 3% e as 6x são exemplos.
- [ ] Prazo de troca da loja.
- [ ] Regra dos pontos e prêmios. O valor inicial, 1 ponto a cada R$ 10, é um exemplo. No servidor, o programa começa **desligado**: ligue em **Pontos** quando definir.

**Revisar**

- [ ] Termos, privacidade, frete e trocas com um advogado. Os textos prontos são modelos.
- [ ] A categoria **Tabacaria**. A venda de cigarro eletrônico é proibida no Brasil, e a de produtos de tabaco pela internet também é restrita. Confirme com o advogado o que pode ser vendido ou oculte a categoria.
- [ ] Se o repositório no GitHub deve ficar privado.

## Durante o deploy

- [ ] Criar o `.env` no servidor com chaves novas. Não copie o `.env` do seu computador.
- [ ] Apontar o domínio para o servidor.
- [ ] Criar o acesso do proprietário e ativar a verificação em duas etapas.
- [ ] Guardar o `.env` e os códigos de recuperação em um gerenciador de senhas.

**Não rode `npm run preparar` nem `npm run db:exemplos` no servidor.** Eles são só para o seu computador.

## Depois do deploy, antes de divulgar

- [ ] Preencher **Configurações** no painel. O WhatsApp é o primeiro: sem ele, os botões de WhatsApp levam à página de contato.
- [ ] Cadastrar produtos, banners e regras de frete. O que você cadastrou no computador não vai junto.
- [ ] Criar a regra **Entrega em Uberlândia** e marcar “Entrega feita pela loja”.
- [ ] Ligar o Mercado Pago e testar, seguindo [Ligar o Pix e o cartão](PAGAMENTOS.md).
- [ ] Testar os e-mails: criar conta, recuperar senha e fazer um pedido.
- [ ] Configurar SPF, DKIM e DMARC no domínio, para os e-mails não caírem no spam.
- [ ] Ligar o Melhor Envio, se for usar.
- [ ] Criar o acesso de cada funcionário, com o perfil certo.
- [ ] Restaurar um backup em outro lugar, para ter certeza de que funciona.

## Rotina depois de abrir

- [ ] Todo dia: pedidos pagos, trocas, mensagens e estoque baixo.
- [ ] Toda semana: copiar os backups para fora do servidor.
- [ ] Todo mês: atualizar o servidor e as dependências, e revisar quem tem acesso ao painel.
