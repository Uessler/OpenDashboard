# ADR 0006: Token de convite derivado por HMAC

**Status:** aceito (03/12/2026)

## Contexto
O banco deve guardar só o hash do token de convite. O e-mail, porém, sai de forma assíncrona e pode ser reenviado (ADR 0004). Se o token em texto puro fosse no payload do evento, ele ficaria gravado na tabela `event_publication`, e guardar só o hash perderia o sentido.

## Decisão
- `token = base64url_sem_padding(HMAC-SHA256(INVITATION_TOKEN_SECRET, invitationId))`, ou seja, 32 bytes pseudoaleatórios.
- O banco guarda só `SHA-256(token)`. Para validar um token recebido, basta calcular o hash e procurar no banco, sem precisar da chave.
- O evento `InvitationCreated` leva só o `invitationId` e o locale. Quem envia o e-mail recalcula o token com a chave.
- `INVITATION_TOKEN_SECRET`:
  - é obrigatória fora dos perfis `dev` e `test`, e a aplicação não sobe sem ela;
  - tem no mínimo 32 bytes;
  - nos perfis `dev` e `test` existe um valor fixo de desenvolvimento;
  - fica fora do banco e é a mesma em todas as instâncias.
- O envio é limitado em tentativas de SMTP. Um evento cujo token não confere mais com o hash (porque a chave foi trocada) é encerrado sem enviar.

## Consequências
- Um vazamento só do banco não expõe tokens válidos. Quem tiver o banco **e** a chave consegue derivar os tokens: proteja a chave como qualquer segredo.
- **Trocar a chave** não invalida os links já enviados, porque a validação usa o hash. Mas convites cujo e-mail ainda estava pendente não podem mais ser reconstruídos. Nesse caso, o convite precisa ser feito de novo, já que convidar de novo o mesmo e-mail substitui o convite anterior.
- O token nunca aparece em logs.
