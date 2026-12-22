import "../apoio/componentes";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { EstadoPonto } from "@/lib/ponto/form";
import type { Linha } from "../apoio/supabase-falso";
import { entrar, FUNC, LOJA } from "../unidade/ponto-apoio";

const t = vi.hoisted(() => ({ banco: null as unknown }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => t.banco }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/navigation", () => ({
  redirect: (para: string) => Promise.reject(new Error(`REDIRECT ${para}`)),
  notFound: () => Promise.reject(new Error("404")),
  useRouter: () => ({ push: () => {}, refresh: () => {} }),
  usePathname: () => "/",
  unstable_rethrow: () => {},
}));

import { DecidirAjuste } from "@/app/(app)/ponto/ajustes/decidir-form";
import { NovoAjusteForm } from "@/app/(app)/ponto/ajustes/novo-ajuste-form";
import EspelhoPage from "@/app/(app)/ponto/espelho/page";
import EditarJornadaPage from "@/app/(app)/ponto/jornadas/[id]/page";
import FeriadosPage from "@/app/(app)/ponto/jornadas/feriados/page";
import { DecidirJustificativa } from "@/app/(app)/ponto/justificativas/decidir-form";
import JustificativasPage from "@/app/(app)/ponto/justificativas/page";

const J = "00000000-0000-4000-8000-0000000000d1";
const MOTIVO = /Motivo da exceção \(mês fechado\)/;
const TRAVADO = "Esta marcação é do turno que começou em 31/10/2026, e o ponto de 10/2026 está fechado: só o administrador muda, informando o motivo.";

beforeEach(() => void vi.spyOn(console, "error").mockImplementation(() => {}));

describe("motivo da exceção", () => {
  /** Uma ação que recusa por mês fechado na primeira vez, por outro motivo na segunda e aceita na terceira. */
  function acaoQuePede() {
    const enviados: Record<string, FormDataEntryValue>[] = [];
    const respostas: EstadoPonto[] = [{ erro: TRAVADO, erros: { motivo_fechado: "Diga o motivo da exceção." } }, { erro: "Outra recusa." }, { ok: "Salvo." }];
    const action = async (_: EstadoPonto, fd: FormData) => {
      enviados.push(Object.fromEntries(fd));
      return respostas[enviados.length - 1];
    };
    return { action, enviados };
  }
  const digitar = (rotulo: string | RegExp, valor: string) => fireEvent.change(screen.getByLabelText(rotulo), { target: { value: valor } });

  it.each([
    ["aprovar um ajuste", (a: ReturnType<typeof acaoQuePede>["action"]) => <DecidirAjuste action={a} id="1" resumo="Pedido" mesFechado={false} />, "Aprovar"],
    ["abonar uma justificativa", (a: ReturnType<typeof acaoQuePede>["action"]) => <DecidirJustificativa action={a} id="1" resumo="Pedido" mesFechado={false} />, "Abonar"],
  ])("%s: quando o banco pede, o campo aparece com o que já foi digitado e continua até dar certo", async (_, tela, botao) => {
    const { action, enviados } = acaoQuePede();
    render(tela(action));
    fireEvent.click(screen.getByRole("button", { name: botao }));
    const janela = await screen.findByRole("dialog");
    const enviar = () => fireEvent.click(within(janela).getByRole("button", { name: botao }));
    expect(screen.queryByLabelText(MOTIVO)).toBeNull();
    digitar("Observação (opcional)", "Conferido com a loja");
    enviar();

    const campo = await screen.findByLabelText(MOTIVO);
    expect(within(janela).getByText(TRAVADO)).toBeTruthy();
    expect(campo.getAttribute("aria-invalid")).toBe("true");
    expect((screen.getByLabelText("Observação (opcional)") as HTMLInputElement).value).toBe("Conferido com a loja");
    digitar(MOTIVO, "Acerto pedido pelo RH");
    enviar();
    expect(await within(janela).findByText("Outra recusa.")).toBeTruthy();
    expect((screen.getByLabelText(MOTIVO) as HTMLInputElement).value).toBe("Acerto pedido pelo RH");
    enviar();
    expect(await within(janela).findByText("Salvo.")).toBeTruthy();
    expect(enviados.map((e) => e.motivo_fechado)).toEqual([undefined, "Acerto pedido pelo RH", "Acerto pedido pelo RH"]);
    expect(enviados[2].resposta).toBe("Conferido com a loja");
  });

  it("ajuste direto: o horário e a explicação continuam na tela quando o campo aparece", async () => {
    const { action, enviados } = acaoQuePede();
    render(<NovoAjusteForm action={action} employeeId={FUNC} data="2026-11-01" marcacoes={[]} sugestaoTipo="saida" podeExtra direto />);
    const horario = document.querySelector<HTMLInputElement>('input[name="horario"]')!;
    fireEvent.change(horario, { target: { value: "06:00" } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar ajuste" }));
    const campo = await screen.findByLabelText(MOTIVO);
    expect(document.querySelector<HTMLInputElement>('input[name="horario"]')!.value).toBe("06:00");
    await waitFor(() => expect(document.activeElement).toBe(campo));
    fireEvent.change(campo, { target: { value: "Acerto pedido pelo RH" } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar ajuste" }));
    await waitFor(() => expect(enviados).toHaveLength(2));
    expect(enviados[1]).toMatchObject({ horario: "06:00", motivo_fechado: "Acerto pedido pelo RH" });
  });
});

describe("telas que falam de mês fechado", () => {
  const equipe = () => [{ id: FUNC, nome: "Pessoa de teste", matricula: "10", cargo: null, branch_id: LOJA, department_id: null, status: "ativo", data_admissao: null, data_desligamento: null, filial_codigo: "T01", filial_nome: "Loja de teste", departamento: null }];
  const fechamento = { id: "f", competencia: "2026-10-01", branch_id: LOJA, status: "fechado", resumo: {}, fechado_em: "2026-11-03T12:00:00Z" };
  /** Segunda a sexta, 8 horas. Só veio no dia 5: as outras 21 segundas a sextas de outubro são falta (−168 h). */
  const tabelas = (o: Record<string, Linha[]> = {}): Record<string, Linha[]> => ({
    branches: [{ id: LOJA, codigo: "T01", nome: "Loja de teste", ativo: true, organizations: null }],
    ponto_jornadas: [{ id: J, nome: "Comercial", descricao: null, tipo: "semanal", branch_id: null, ciclo_dias: null, data_base: null, tolerancia_min: 10, ativo: true, updated_at: "2026-01-01T00:00:00Z" }],
    ponto_jornada_dias: [1, 2, 3, 4, 5].map((posicao) => ({ jornada_id: J, posicao, folga: false, entrada: "08:00", intervalo_inicio: "12:00", intervalo_fim: "13:00", saida: "17:00" })),
    ponto_config_filial: [{ branch_id: LOJA, jornada_padrao_id: J, exige_localizacao: false, inicio_controle: "2026-01-01" }],
    ponto_marcacoes: [["entrada", "11:00"], ["intervalo_inicio", "15:00"], ["intervalo_fim", "16:00"], ["saida", "20:00"]].map(([tipo, h], i) => ({ id: `m${i}`, nsr: i + 1, employee_id: FUNC, branch_id: LOJA, momento: `2026-10-05T${h}:00Z`, tipo, metodo: "relogio_pin", origem: "registro", anulada: false })),
    ponto_fechamentos: [{ ...fechamento }],
    ponto_banco_movimentos: [{ id: "b", employee_id: FUNC, data: "2026-10-31", minutos: -168 * 60, tipo: "fechamento", fechamento_id: "f" }],
    ponto_feriados: [{ id: "x", data: "2026-10-12", nome: "Feriado de teste", abrangencia: "nacional", branch_id: null }],
    ...o,
  });
  const abrir = async (pagina: (p: never) => Promise<React.ReactElement>, sp: Record<string, string> = {}, o: Partial<Parameters<typeof entrar>[0]> = {}, id = "") => {
    cleanup();
    t.banco = entrar({ papel: "rh", tabelas: tabelas(), ...o, rpc: { ponto_equipe: equipe, ...o.rpc } }).banco;
    render(await pagina({ params: Promise.resolve({ id }), searchParams: Promise.resolve(sp) } as never));
  };
  const espelho = { mes: "2026-10", funcionario: FUNC };

  it("espelho: diz quando o saldo calculado hoje ficou diferente do que o fechamento lançou", async () => {
    await abrir(EspelhoPage, espelho, { tabelas: tabelas({ ponto_feriados: [] }) });
    expect(screen.getByText(/Mês fechado em 03\/11\/2026/)).toBeTruthy();
    expect(screen.queryByText("O espelho mudou depois do fechamento")).toBeNull();
    // um feriado cadastrado depois tira uma falta de 8 horas
    await abrir(EspelhoPage, espelho);
    expect(screen.getByText("O espelho mudou depois do fechamento")).toBeTruthy();
    expect(screen.getByText(/lançou −168:00 no banco de horas; pelo cálculo de hoje o saldo seria −160:00/)).toBeTruthy();
  });

  it("espelho com a cópia do fechamento: mostra que os números são os daquele dia", async () => {
    const { guardarEspelho } = await import("@/lib/ponto/espelho-guardado");
    const { apurar, listarEquipe } = await import("@/lib/data/ponto");
    t.banco = entrar({ papel: "rh", tabelas: tabelas({ ponto_feriados: [] }), rpc: { ponto_equipe: equipe } }).banco;
    const [ap] = await apurar(await listarEquipe(), "2026-10-01", "2026-10-31");
    const copia = { fechamento_id: "f", employee_id: FUNC, competencia: "2026-10-01", gravado_em: "2026-11-03T12:00:00Z", dados: guardarEspelho(ap.dias) };
    await abrir(EspelhoPage, espelho, { tabelas: tabelas({ ponto_fechamento_espelhos: [copia] }), rpc: { recursos_ligados: () => ["ponto_espelho_congelado"] } });
    expect(screen.getByText(/Os números são os do dia do fechamento/)).toBeTruthy();
    expect(screen.queryByText("O espelho mudou depois do fechamento")).toBeNull();
    expect(screen.getAllByText("−168:00").length).toBeGreaterThan(0);
  });

  it("editar jornada: avisa quais meses fechados usam o modelo", async () => {
    await abrir(EditarJornadaPage, {}, {}, J);
    expect(screen.getByText("Mudar esta jornada mexe em mês que já foi fechado")).toBeTruthy();
    expect(screen.getByText(/Alcança mês já fechado \(10\/2026\)/)).toBeTruthy();
    await abrir(EditarJornadaPage, {}, { tabelas: tabelas({ ponto_fechamentos: [] }) }, J);
    expect(screen.queryByText("Mudar esta jornada mexe em mês que já foi fechado")).toBeNull();
  });

  it("remover feriado: a pergunta não promete que o mês fechado fica como está", async () => {
    await abrir(FeriadosPage, { ano: "2026" });
    fireEvent.click(screen.getByRole("button", { name: "Remover" }));
    const janela = await screen.findByRole("dialog");
    expect(janela.textContent).toContain("Alcança mês já fechado (10/2026)");
    expect(janela.textContent).not.toContain("Meses já fechados não mudam");
  });

  it("justificativa de três meses: o do meio fechado também conta", async () => {
    const justificativa = { id: "j", employee_id: FUNC, branch_id: LOJA, inicio: "2026-01-31", fim: "2026-03-02", motivo_tipo: "atestado_medico", motivo: "Atestado", status: "pendente", solicitado_em: "2026-03-03T12:00:00Z", solicitado_por: "outra", employees: { nome: "Pessoa de teste" }, branches: { codigo: "T01", nome: "Loja de teste" } };
    const doMeio = tabelas({ ponto_justificativas: [justificativa], ponto_fechamentos: [{ ...fechamento, competencia: "2026-02-01" }] });
    await abrir(JustificativasPage, { aba: "decidir" }, { tabelas: doMeio });
    expect(screen.getByText("Mês fechado")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Abonar" })).toBeNull(); // só o administrador decide
  });
});
