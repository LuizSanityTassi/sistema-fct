import "../apoio/componentes";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { RespostaAjuste } from "@/app/(app)/escalas/actions";

const t = vi.hoisted(() => ({ ajustar: vi.fn(), atualizar: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: t.atualizar }) }));
vi.mock("@/app/(app)/escalas/actions", () => ({ ajustarDia: t.ajustar }));

import { Calendario } from "@/app/(app)/escalas/simulacao/[lote]/calendario";
import { DIAS, gerarOpcoes, type ConfigFilial } from "@/lib/escalas/motor";

const config: ConfigFilial = {
  branchId: "b", codigo: "T01", nome: "Loja de teste", minimos: {}, acordoJornadaEstendida: false, folgasPermitidas: [2, 3],
  horarios: Object.fromEntries(DIAS.map((d) => [d, { abre: "08:00", fecha: "18:00" }])) as ConfigFilial["horarios"],
};
const [escala] = gerarOpcoes(config, [{ id: "a", nome: "Ana de Teste", funcao: "atendente", situacao: "ativo", horasDia: 8, intervaloMin: 60 }], { ano: 2027, mes: 1, opcoes: 1, inicio: "2027-01-04", fim: "2027-01-17" });
const trabalho = escala.equipe[0].turnos.find((x) => x.status === "trabalho")!;
/** A escala depois que outra pessoa mudou o mesmo dia. */
const mudada = escala.equipe.map((p) => ({ ...p, turnos: p.turnos.map((x) => (x.data === trabalho.data ? { ...x, inicio: "10:00", fim: "19:00", intervaloInicio: "14:00", intervaloFim: "15:00" } : x)) }));
const tela = (versao: string, equipe = escala.equipe) => (
  <Calendario simId="s" versao={versao} ano={2027} mes={1} inicio="2027-01-04" fim="2027-01-17" jornadaSemanal={40} equipe={equipe} cobertura={escala.cobertura} abertura={{}} editavel />
);
const responde = (r: RespostaAjuste) => t.ajustar.mockResolvedValueOnce(r);

beforeEach(() => {
  t.ajustar.mockReset();
  t.atualizar.mockReset();
});

describe("calendário da escala", () => {
  it("escala mudada por outra pessoa: avisa, busca a de agora e mantém o que foi digitado para salvar de novo", async () => {
    const { rerender } = render(tela("versão 1"));
    fireEvent.click(screen.getAllByRole("button", { name: new RegExp(`Ajustar Ana de Teste · ${String(trabalho.data).padStart(2, "0")}/01`) })[0]);
    const janela = await screen.findByRole("dialog");
    fireEvent.change(within(janela).getByLabelText("Entrada"), { target: { value: "09:15" } });
    fireEvent.change(within(janela).getByLabelText("Saída final"), { target: { value: "18:15" } });

    responde({ erro: "Esta escala mudou.", mudou: true });
    fireEvent.click(within(janela).getByRole("button", { name: "Salvar ajuste" }));
    expect(await within(janela).findByText("Esta escala mudou.")).toBeTruthy();
    expect(t.atualizar).toHaveBeenCalledTimes(1);
    rerender(tela("versão 2", mudada));
    expect(await within(janela).findByText("10:00 às 19:00, almoço 14:00 às 15:00")).toBeTruthy();

    responde({ ok: "Ajuste salvo." });
    fireEvent.click(within(janela).getByRole("button", { name: "Salvar ajuste" }));
    expect(await screen.findByText("Ajuste salvo.")).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(t.ajustar.mock.calls.map(([, ajuste, , versao]) => [ajuste.inicio, ajuste.fim, versao])).toEqual([
      ["09:15", "18:15", "versão 1"],
      ["09:15", "18:15", "versão 2"],
    ]);
  });
});
