-- Área de chegada dos arquivos enviados pelos formulários (src/lib/arquivos/entrada.ts).
--
-- Por quê: a Vercel recusa pedido ao servidor acima de 4,5 MB. Formulários que prometiam 8, 20 ou 40 MB passavam o arquivo pelo
-- servidor e falhavam com foto de celular ou documento escaneado. Com a entrada, o navegador manda o arquivo direto para cá, com
-- um endereço assinado pelo servidor, e o formulário leva só a referência.
--
-- Quem acessa: ninguém pela API. De propósito não há política em storage.objects para este bucket; o envio usa o endereço
-- assinado e a leitura é feita pelo servidor (service_role), que grava no lugar definitivo com as permissões de quem enviou.
-- O que sobrar é apagado pelo próprio portal depois de um dia.
--
-- Até ser aplicada, o portal continua mandando o arquivo junto no formulário, como antes (limite de 4 MB).
-- Para desfazer: esvaziar e apagar o bucket "entrada" no painel do Storage. Nenhuma tabela depende dele.
insert into storage.buckets (id, name, public, file_size_limit)
values ('entrada', 'entrada', false, 41943040)
on conflict (id) do nothing;
