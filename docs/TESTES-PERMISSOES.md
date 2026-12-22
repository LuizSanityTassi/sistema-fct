# Testes de permissão (Etapa 11)

Executados em 13/10/2026 direto no banco, com o RLS aplicado, usando `private.teste_permissoes(uuid[])`
(migração 0013). Os usuários de teste têm e-mail `teste.*@fct.local` e senha aleatória — não conseguem
logar; existem só para estes testes. Podem ser desativados ou apagados em Administração → Usuários /
Supabase → Authentication.

Base no momento do teste: 53 unidades, 358 funcionários (todos com salário vigente), folha de
outubro/2026 gerada (358 registros), 0 chamados, 0 documentos.

| O que o papel enxerga / consegue        | RH        | TI       | Gerente F301 | Usuário F301 |
|-----------------------------------------|-----------|----------|--------------|--------------|
| Funcionários visíveis                   | 358       | 0        | 5 (só F301)  | 0            |
| Salários / salário vigente              | 358 / 358 | 0 / 0    | 0 / 0        | 0 / 0        |
| Registros de folha                      | 358       | 0        | 0            | 0            |
| Unidades (cadastro é público interno)   | 53        | 53       | 53           | 53           |
| Perfis de usuário                       | 5 (todos) | 5        | 1 (o próprio)| 1 (o próprio)|
| Auditoria                               | 0 (só admin) | 0     | 0            | 0            |
| Contagem de funcionários por unidade    | 53        | 0        | 1 (F301)     | 0            |
| Alterar salários (linhas afetadas)      | 358       | 0        | 0            | 0            |
| Alterar funcionários (linhas afetadas)  | 358       | 0        | 0            | 0            |
| Alterar unidades (linhas afetadas)      | 0 (só admin) | 0     | 0            | 0            |
| Abrir chamado em nome próprio           | permitido | permitido| permitido    | permitido    |
| Abrir chamado em nome de outro          | negado    | negado   | negado       | negado       |
| Enviar documento de funcionário         | permitido | negado   | negado       | negado       |

Conclusões:

- Salário e folha ficam restritos a Administrador e RH, inclusive para o gerente da própria unidade.
- Gerente e usuário só alcançam a própria unidade; o usuário comum não vê cadastro de funcionários.
- TI atende chamados mas não acessa dados de RH.
- Ninguém abre chamado em nome de outra pessoa; a auditoria é só do administrador.
- As telas seguem a mesma regra pelo menu (`src/lib/nav.ts`) e por `exigirAcesso()` em cada página,
  mas a barreira real é o RLS: mesmo chamando a API diretamente, os dados acima são o máximo que cada
  papel obtém.

Para repetir após mudanças nas políticas:

```sql
select jsonb_pretty(private.teste_permissoes(array[
  'd70b5bc7-2389-4360-9b39-52478f7aa14e'::uuid, -- TESTE RH
  '60d67098-e0ec-4b3c-af93-895e5aa367e5'::uuid, -- TESTE TI
  '19c3c9ff-acc6-4a72-988d-da5f9ddc92ee'::uuid, -- TESTE Gerente F301
  '2ecb6070-899b-47f9-bdbb-5176baa8fec9'::uuid  -- TESTE Usuário F301
]));
```

## Leitura por papel, com os papéis novos (09/12/2026)

Executado direto no banco com `private.teste_leitura(uuid[])` (migração 0204), que só lê: conta as linhas e as filiais
que o RLS deixa cada usuário ver. Um usuário real e ativo de cada papel, já com a regra nova do Click (0203). Base:
53 filiais no cadastro, 401 funcionários.

| Papel (usuário testado)  | Funcionários (filiais) | Salários | Quebras de caixa (filiais) | Lançamentos financeiros | Vendas Trier (filiais) | Click (filiais) | CRM (filiais) | Notas de compras | Auditoria |
|--------------------------|------------------------|----------|----------------------------|-------------------------|------------------------|-----------------|---------------|------------------|-----------|
| admin                    | 401 (53)               | 389      | 9.803 (45)                 | 26.506                  | 34.412 (58)            | 28.835 (45)     | 14.100 (45)   | 16.091           | 7.794     |
| rh                       | 401 (53)               | 389      | 2.641 (45, só quebras)     | 0                       | 0                      | 0               | 0             | 0                | 0         |
| financeiro               | 0                      | 0        | 9.803 (45)                 | 26.506                  | 34.412 (58)            | 28.835 (45)     | 14.100 (45)   | 0                | 0         |
| contador                 | 0                      | 0        | 0                          | 26.506                  | 0                      | 28.835 (45)     | 0             | 0                | 0         |
| coordenador (regional Sul) | 129 (19)             | 0        | 1.163 (16)                 | 0                       | 11.459 (19)            | 10.519 (16)     | 4.904 (16)    | 0                | 0         |
| gerente (F421 + 1 extra) | 15 (2)                 | 0        | 65 (2)                     | 0                       | 1.188 (2)              | 1.234 (2)       | 490 (2)       | 0                | 0         |
| líder de loja            | 14 (3)                 | 0        | 133 (2)                    | 0                       | 1.180 (2)              | 1.223 (2)       | 421 (2)       | 0                | 0         |
| usuário (F019)           | 0                      | 0        | 1 (a do próprio caixa)     | 0                       | 0                      | 0               | 0             | 0                | 0         |
| compras                  | 0                      | 0        | 0                          | 0                       | 0                      | produtos (45)   | 0             | 16.091           | 0         |
| diretor de compras       | 401 (53)               | 0        | 0                          | 0                       | 0                      | 0               | 0             | 16.091           | 0         |
| relógio (F011)           | 0                      | 0        | 0                          | 0                       | 0                      | 0               | 0             | 0                | 0         |

Conclusões:

- Salário e folha seguem só com admin e RH. Nenhum papel novo desta tabela alcança salário (os cargos com poderes de
  administrador, criados depois, alcançam: veja o último item).
- O coordenador fica na regional dele em funcionários, quebras, vendas, CRM e agora também no Click (16 filiais da
  regional Sul; antes da 0203 eram as 45).
- Gerente e líder de loja ficam nas filiais deles. O usuário comum vê só a própria quebra. O relógio não lê nada.
- O financeiro não vê funcionários; o contador vê só o financeiro/contábil e o Click.
- O diretor de compras foi medido numa transação de escrita. No uso real (telas em GET, transação só de leitura), ele
  lê também os dados dos papéis marcados em `papeis_leitura`, então os números dele na tela podem ser maiores.
- Um dos usuários de TI tem `admin_sistema`, por isso o TI não entrou nesta tabela (ele veria igual ao admin).
- Cargos com poderes de administrador (migrações 0220 e 0221, 22/12/2026): Diretor Geral, Diretor Comercial, Coordenadora
  Financeira, Coordenadora RH/DP, Consultoria e Coordenadora Marketing têm `admin_sistema` sempre ligado e leem o mesmo
  que o admin, inclusive salário e folha. Medido em 22/12/2026 com a mesma `private.teste_leitura`: os dois diretores
  deram números iguais aos do admin nas 18 tabelas. Os outros quatro cargos ainda não tinham ninguém para medir.

Para repetir (um usuário ativo por papel, escolhido na hora). Quem tem `admin_sistema` marcado à parte fica de fora, porque
lê como admin e não representa o papel; nos seis cargos acima a marcação é do próprio cargo, então eles entram:

```sql
select jsonb_pretty(private.teste_leitura((
  select array_agg(id) from (
    select distinct on (papel) id from public.profiles
     where ativo and email not like '%@fct.local'
       and (not coalesce(admin_sistema, false)
            or papel in ('diretor_geral', 'diretor_comercial', 'coordenadora_financeira', 'coordenadora_rh_dp',
                         'consultoria', 'coordenadora_marketing'))
     order by papel, ultimo_acesso desc nulls last) x)));
```

## Reserva do envio ao Omie (22/12/2026)

Todo envio de conta conciliada pela API do Omie, da tela ou automático, começa em `conc_reservar_envio`. Desde a migração
0223 ela aceita também o robô do servidor. Testado num banco descartável (PGlite) com o SQL das migrações 0130, 0131, 0209 e
0223:

| Quem chama                                            | Reserva?                         |
|-------------------------------------------------------|----------------------------------|
| Robô do servidor (`service_role`, sem usuário)        | sim                              |
| Administrador e Financeiro                            | sim                              |
| Usuário logado sem o papel, ou Financeiro desativado  | não                              |
| Token sem papel                                       | não                              |
| Acesso anônimo                                        | não (sem permissão de executar)  |

Para repetir (o PGlite não fica no `package.json`):

```bash
npm i --no-save @electric-sql/pglite@0.6.4
node --test supabase/tests/conc_reservar_envio.test.mjs
```
