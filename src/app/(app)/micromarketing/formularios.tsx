"use client";

import * as React from "react";
import { useActionState } from "react";
import { Camera, Check, Crosshair, LocateFixed, MapPin, Search } from "lucide-react";
import { AvisoAtencao, AvisoSucesso, Campo, ErroFormulario, SelectNativo } from "@/components/form/campo";
import { ConfirmarAcao } from "@/components/layout/confirmar-acao";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { BUSCAS_EMPRESAS, PAGINAS_POR_BUSCA } from "@/lib/micromarketing/google";
import { ETAPAS, ORDEM_ETAPAS, RESULTADOS, type Resultado } from "@/lib/micromarketing/regras";
import { apagarEmpresa, apagarVisita, buscarEmpresasGoogle, registrarVisita, salvarEmpresa, salvarLocalLoja, salvarMeta, type EstadoMkt } from "./actions";

type Posicao = { lat: number; lng: number; precisao: number };

/** Pede a posição ao celular (o navegador pergunta uma vez se pode). */
function pegarPosicao(): Promise<Posicao> {
  return new Promise((ok, falhou) => {
    if (!("geolocation" in navigator)) return falhou(new Error("Este aparelho não dá a localização."));
    navigator.geolocation.getCurrentPosition(
      (p) => ok({ lat: p.coords.latitude, lng: p.coords.longitude, precisao: p.coords.accuracy }),
      (e) => falhou(new Error(e.code === e.PERMISSION_DENIED ? "A localização está bloqueada para o portal: libere nas configurações do navegador." : "Não consegui a localização agora. Tente de novo ao ar livre.")),
      { enableHighAccuracy: true, timeout: 20_000, maximumAge: 30_000 },
    );
  });
}

/** Diminui a foto no próprio celular (até 1600 px, JPG): sobe rápido e ocupa pouco. */
async function reduzirFoto(arquivo: File): Promise<File> {
  try {
    const bmp = await createImageBitmap(arquivo);
    const escala = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bmp.width * escala);
    canvas.height = Math.round(bmp.height * escala);
    canvas.getContext("2d")?.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/jpeg", 0.82));
    return blob ? new File([blob], "visita.jpg", { type: "image/jpeg" }) : arquivo;
  } catch {
    return arquivo;
  }
}

const enviarSemLimpar = (enviar: (fd: FormData) => void, antes?: (fd: FormData) => Promise<void>) => (e: React.FormEvent<HTMLFormElement>) => {
  e.preventDefault();
  const fd = new FormData(e.currentTarget);
  void (async () => {
    if (antes) await antes(fd);
    React.startTransition(() => enviar(fd));
  })();
};

function Mensagens({ estado }: { estado: EstadoMkt }) {
  return (
    <>
      <ErroFormulario mensagem={estado.erro} />
      <AvisoSucesso mensagem={estado.ok} />
      {estado.avisos?.map((a, i) => (
        <AvisoAtencao key={i} mensagem={a} />
      ))}
    </>
  );
}

/** Marca a loja no mapa: pelo GPS (estando na loja) ou pelo endereço (Google). E o raio da busca. */
export function LocalLojaForm({ branchId, temGoogle, raio, marcada }: { branchId: string; temGoogle: boolean; raio: number; marcada: boolean }) {
  const [estado, enviar, pendente] = useActionState<EstadoMkt, FormData>(salvarLocalLoja, {});
  const [erroGps, setErroGps] = React.useState("");
  const [buscandoGps, setBuscandoGps] = React.useState(false);
  const raioRef = React.useRef<HTMLSelectElement>(null);
  const mandar = (modo: string, pos?: Posicao) => {
    const fd = new FormData();
    fd.set("branch_id", branchId);
    fd.set("modo", modo);
    fd.set("raio_m", raioRef.current?.value ?? String(raio));
    if (pos) {
      fd.set("lat", String(pos.lat));
      fd.set("lng", String(pos.lng));
      fd.set("precisao", String(pos.precisao));
    }
    React.startTransition(() => enviar(fd));
  };
  const usarGps = async () => {
    setErroGps("");
    setBuscandoGps(true);
    try {
      mandar("gps", await pegarPosicao());
    } catch (e) {
      setErroGps(e instanceof Error ? e.message : String(e));
    } finally {
      setBuscandoGps(false);
    }
  };
  const ocupado = pendente || buscandoGps;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end gap-2">
        <label className="grid gap-1 text-sm">
          <span className="font-medium">Raio da busca</span>
          <SelectNativo ref={raioRef} defaultValue={String(raio)} className="w-36" disabled={ocupado}>
            {[500, 1000, 1500, 2000, 3000].map((r) => (
              <option key={r} value={r}>
                {r < 1000 ? `${r} m` : `${r / 1000} km`.replace(".", ",")}
              </option>
            ))}
          </SelectNativo>
        </label>
        <Button type="button" onClick={usarGps} disabled={ocupado}>
          <LocateFixed data-icon="inline-start" />
          {buscandoGps ? "Pegando a localização…" : "Estou na loja: usar minha localização"}
        </Button>
        {temGoogle && (
          <Button type="button" variant="outline" onClick={() => mandar("endereco")} disabled={ocupado}>
            <MapPin data-icon="inline-start" />
            Achar pelo endereço
          </Button>
        )}
        {marcada && (
          <Button type="button" variant="ghost" onClick={() => mandar("raio")} disabled={ocupado}>
            Só salvar o raio
          </Button>
        )}
      </div>
      <ErroFormulario mensagem={erroGps} />
      <Mensagens estado={estado} />
    </div>
  );
}

/** Procura no Google as empresas no raio da loja. */
export function BuscarGoogleForm({ branchId }: { branchId: string }) {
  const [estado, enviar, pendente] = useActionState<EstadoMkt, FormData>(buscarEmpresasGoogle, {});
  return (
    <form onSubmit={enviarSemLimpar(enviar)} className="space-y-3">
      <input type="hidden" name="branch_id" value={branchId} />
      <fieldset>
        <legend className="mb-1.5 text-sm font-medium">O que procurar</legend>
        <div className="flex flex-wrap gap-2">
          {BUSCAS_EMPRESAS.map((t, i) => (
            <label key={t} className="flex cursor-pointer items-center gap-1.5 rounded-lg border bg-card px-2.5 py-1 text-sm has-checked:border-primary has-checked:bg-primary/5">
              <input type="checkbox" name="termos" value={t} defaultChecked={i < 6} className="accent-primary" />
              {t}
            </label>
          ))}
        </div>
        <p className="mt-1 text-xs text-muted-foreground">Cada item marcado faz até {PAGINAS_POR_BUSCA} consultas ao Google (pago pela conta do Google). Farmácias ficam de fora. O que já está na lista não entra de novo.</p>
      </fieldset>
      <Button type="submit" disabled={pendente}>
        <Search data-icon="inline-start" />
        {pendente ? "Procurando no Google…" : "Buscar empresas no Google"}
      </Button>
      <Mensagens estado={estado} />
    </form>
  );
}

type ValoresEmpresa = {
  id?: string;
  nome: string;
  cnpj: string;
  segmento: string;
  endereco: string;
  telefone: string;
  site: string;
  funcionarios: number | null;
  contato_nome: string;
  contato_cargo: string;
  contato_telefone: string;
  contato_email: string;
  observacao: string;
  etapa?: string;
};

/** Cadastra ou altera uma empresa. Na nova, dá para pegar a posição (estando nela). */
export function EmpresaForm({ branchId, valores }: { branchId: string; valores: ValoresEmpresa }) {
  const [estado, enviar, pendente] = useActionState<EstadoMkt, FormData>(salvarEmpresa, {});
  const [pos, setPos] = React.useState<Posicao | null>(null);
  const [erroGps, setErroGps] = React.useState("");
  const e = estado.erros ?? {};
  const pegar = async () => {
    setErroGps("");
    try {
      setPos(await pegarPosicao());
    } catch (x) {
      setErroGps(x instanceof Error ? x.message : String(x));
    }
  };
  return (
    <form onSubmit={enviarSemLimpar(enviar)} className="space-y-4">
      <input type="hidden" name="branch_id" value={branchId} />
      {valores.id && <input type="hidden" name="id" value={valores.id} />}
      {pos && (
        <>
          <input type="hidden" name="lat" value={pos.lat} />
          <input type="hidden" name="lng" value={pos.lng} />
        </>
      )}
      <div className="grid gap-3 md:grid-cols-3">
        <Campo id="emp-nome" label="Nome" obrigatorio erro={e.nome} className="md:col-span-2">
          <Input id="emp-nome" name="nome" defaultValue={valores.nome} maxLength={200} />
        </Campo>
        <Campo id="emp-cnpj" label="CNPJ" erro={e.cnpj}>
          <Input id="emp-cnpj" name="cnpj" defaultValue={valores.cnpj} inputMode="numeric" placeholder="só números" />
        </Campo>
        <Campo id="emp-seg" label="Ramo">
          <Input id="emp-seg" name="segmento" defaultValue={valores.segmento} maxLength={120} placeholder="indústria, escola, mercado…" />
        </Campo>
        <Campo id="emp-func" label="Funcionários (aprox.)" erro={e.funcionarios}>
          <Input id="emp-func" name="funcionarios" type="number" min={0} defaultValue={valores.funcionarios ?? ""} />
        </Campo>
        <Campo id="emp-tel" label="Telefone da empresa">
          <Input id="emp-tel" name="telefone" defaultValue={valores.telefone} maxLength={40} />
        </Campo>
        <Campo id="emp-end" label="Endereço" className="md:col-span-2">
          <Input id="emp-end" name="endereco" defaultValue={valores.endereco} maxLength={300} />
        </Campo>
        <Campo id="emp-site" label="Site">
          <Input id="emp-site" name="site" defaultValue={valores.site} maxLength={300} />
        </Campo>
        <Campo id="emp-cnome" label="Contato (RH, dono…)">
          <Input id="emp-cnome" name="contato_nome" defaultValue={valores.contato_nome} maxLength={120} />
        </Campo>
        <Campo id="emp-ccargo" label="Cargo do contato">
          <Input id="emp-ccargo" name="contato_cargo" defaultValue={valores.contato_cargo} maxLength={80} />
        </Campo>
        <Campo id="emp-ctel" label="Telefone do contato">
          <Input id="emp-ctel" name="contato_telefone" defaultValue={valores.contato_telefone} maxLength={40} />
        </Campo>
        <Campo id="emp-cemail" label="E-mail do contato" erro={e.contato_email}>
          <Input id="emp-cemail" name="contato_email" type="email" defaultValue={valores.contato_email} maxLength={120} />
        </Campo>
        {valores.id && (
          <Campo id="emp-etapa" label="Etapa" erro={e.etapa}>
            <SelectNativo id="emp-etapa" name="etapa" defaultValue={valores.etapa}>
              {ORDEM_ETAPAS.map((k) => (
                <option key={k} value={k}>
                  {ETAPAS[k].rotulo}
                </option>
              ))}
            </SelectNativo>
          </Campo>
        )}
        <Campo id="emp-obs" label="Observação" className={valores.id ? "md:col-span-2" : "md:col-span-3"}>
          <Input id="emp-obs" name="observacao" defaultValue={valores.observacao} maxLength={1000} />
        </Campo>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" disabled={pendente}>
          <Check data-icon="inline-start" />
          {pendente ? "Salvando…" : valores.id ? "Salvar empresa" : "Cadastrar empresa"}
        </Button>
        <Button type="button" variant="outline" onClick={pegar} disabled={pendente}>
          <Crosshair data-icon="inline-start" />
          {pos ? `Posição pega (±${Math.round(pos.precisao)} m)` : "Estou na empresa: pegar a posição"}
        </Button>
      </div>
      <ErroFormulario mensagem={erroGps} />
      <Mensagens estado={estado} />
    </form>
  );
}

/** Lança a visita: como foi, com quem falou, foto e o GPS (pego sozinho ao abrir). */
export function VisitaForm({ empresaId, hoje }: { empresaId: string; hoje: string }) {
  const [estado, enviar, pendente] = useActionState<EstadoMkt, FormData>(registrarVisita, {});
  const [resultado, setResultado] = React.useState<Resultado>("apresentou");
  const [pos, setPos] = React.useState<Posicao | null>(null);
  const [gpsMsg, setGpsMsg] = React.useState("Pegando a localização…");
  const [nomeFoto, setNomeFoto] = React.useState("");
  const form = React.useRef<HTMLFormElement>(null);
  const e = estado.erros ?? {};
  const atualizarGps = React.useCallback(() => {
    setGpsMsg("Pegando a localização…");
    pegarPosicao().then(
      (p) => {
        setPos(p);
        setGpsMsg(`Localização pega (±${Math.round(p.precisao)} m).`);
      },
      (x) => {
        setPos(null);
        setGpsMsg(x instanceof Error ? x.message : String(x));
      },
    );
  }, []);
  React.useEffect(() => {
    let vivo = true;
    pegarPosicao().then(
      (p) => {
        if (!vivo) return;
        setPos(p);
        setGpsMsg(`Localização pega (±${Math.round(p.precisao)} m).`);
      },
      (x) => vivo && setGpsMsg(x instanceof Error ? x.message : String(x)),
    );
    return () => {
      vivo = false;
    };
  }, []);
  // visita lançada: limpa o formulário (o nome da foto ajusta já no render; o reset do form é no DOM)
  const [estadoVisto, setEstadoVisto] = React.useState(estado);
  if (estado !== estadoVisto) {
    setEstadoVisto(estado);
    if (estado.ok) setNomeFoto("");
  }
  React.useEffect(() => {
    if (estado.ok) form.current?.reset();
  }, [estado]);
  const antes = async (fd: FormData) => {
    const f = fd.get("foto");
    if (f instanceof File && f.size > 0) fd.set("foto", await reduzirFoto(f));
    else fd.delete("foto");
  };
  return (
    <form ref={form} onSubmit={enviarSemLimpar(enviar, antes)} className="space-y-4">
      <input type="hidden" name="empresa_id" value={empresaId} />
      <input type="hidden" name="resultado" value={resultado} />
      {pos && (
        <>
          <input type="hidden" name="lat" value={pos.lat} />
          <input type="hidden" name="lng" value={pos.lng} />
          <input type="hidden" name="precisao" value={pos.precisao} />
        </>
      )}
      <div role="radiogroup" aria-label="Como foi" className="flex flex-wrap gap-2">
        {(Object.keys(RESULTADOS) as Resultado[]).map((r) => (
          <button
            key={r}
            type="button"
            role="radio"
            aria-checked={resultado === r}
            onClick={() => setResultado(r)}
            className={`rounded-lg border px-3 py-1.5 text-sm ${resultado === r ? "border-primary bg-primary text-primary-foreground" : "bg-card hover:border-primary/40"}`}
          >
            {RESULTADOS[r]}
          </button>
        ))}
      </div>
      {e.resultado && <p className="text-xs font-medium text-destructive">{e.resultado}</p>}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Campo id="vis-data" label="Dia da visita" erro={e.data}>
          <Input id="vis-data" name="data" type="date" max={hoje} defaultValue={hoje} />
        </Campo>
        <Campo id="vis-falou" label="Falou com">
          <Input id="vis-falou" name="falou_com" maxLength={120} placeholder="nome e cargo" />
        </Campo>
        <Campo id="vis-tel" label="Telefone">
          <Input id="vis-tel" name="telefone" maxLength={40} />
        </Campo>
        <Campo id="vis-prox" label="Voltar em" erro={e.proximo_contato} dica="Opcional.">
          <Input id="vis-prox" name="proximo_contato" type="date" min={hoje} />
        </Campo>
        <Campo id="vis-obs" label="Como foi" className="sm:col-span-2 lg:col-span-3">
          <Input id="vis-obs" name="observacao" maxLength={1000} placeholder="o que conversaram, condições, objeções…" />
        </Campo>
        <Campo id="vis-foto" label="Foto" erro={e.foto} dica={nomeFoto || "Fachada ou a conversa (opcional)."}>
          <label className="flex h-9 cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-dashed px-3 text-sm hover:bg-muted">
            <Camera className="size-4" aria-hidden />
            {nomeFoto ? "Trocar foto" : "Tirar / escolher"}
            <input id="vis-foto" name="foto" type="file" accept="image/*" capture="environment" className="sr-only" onChange={(ev) => setNomeFoto(ev.target.files?.[0]?.name ?? "")} />
          </label>
        </Campo>
      </div>
      <p className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        <LocateFixed className="size-3.5" aria-hidden />
        {gpsMsg}
        <button type="button" onClick={atualizarGps} className="underline">
          pegar de novo
        </button>
      </p>
      <Button type="submit" disabled={pendente}>
        <Check data-icon="inline-start" />
        {pendente ? "Lançando…" : "Lançar visita"}
      </Button>
      <Mensagens estado={estado} />
    </form>
  );
}

/** Meta do mês da loja. */
export function MetaForm({ branchId, mes, visitas, convenios }: { branchId: string; mes: string; visitas: number | null; convenios: number | null }) {
  const [estado, enviar, pendente] = useActionState<EstadoMkt, FormData>(salvarMeta, {});
  return (
    <form onSubmit={enviarSemLimpar(enviar)} className="flex flex-wrap items-end gap-2">
      <input type="hidden" name="branch_id" value={branchId} />
      <input type="hidden" name="mes" value={mes} />
      <label className="grid gap-1 text-sm">
        <span className="font-medium">Visitas no mês</span>
        <Input name="visitas" type="number" min={0} max={10000} defaultValue={visitas ?? ""} className="w-28" />
      </label>
      <label className="grid gap-1 text-sm">
        <span className="font-medium">Convênios no mês</span>
        <Input name="convenios" type="number" min={0} max={1000} defaultValue={convenios ?? ""} className="w-28" />
      </label>
      <Button type="submit" variant="outline" disabled={pendente}>
        {pendente ? "Salvando…" : "Salvar meta"}
      </Button>
      <div className="basis-full">
        <Mensagens estado={estado} />
      </div>
    </form>
  );
}

/** Apagar com confirmação (visita ou empresa). Quando não dá para apagar, a janela continua aberta e diz por quê. */
export function BotaoApagar({ tipo, id, descricao }: { tipo: "visita" | "empresa"; id: string; descricao: string }) {
  const visita = tipo === "visita";
  return (
    <ConfirmarAcao
      titulo={visita ? "Apagar esta visita?" : "Apagar esta empresa?"}
      descricao={visita ? `${descricao}. A foto também sai. A etapa da empresa não volta sozinha: se precisar, ajuste em “Dados da empresa”.` : `${descricao}. Só sai se não tiver visita lançada.`}
      rotuloBotao={visita ? "Apagar" : "Apagar empresa"}
      variant="destructive"
      tamanho="sm"
      action={visita ? apagarVisita : apagarEmpresa}
      campos={{ id }}
    />
  );
}
