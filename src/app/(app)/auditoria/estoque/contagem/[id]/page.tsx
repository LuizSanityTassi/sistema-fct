import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { exigirAcesso } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { origemDoSistema, svgQr } from "@/lib/ti/qr";
import { AppContagem } from "./app-contagem";

export const metadata = { title: "Contagem de estoque" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Tela de contagem: abre para quem audita a loja, para quem entrou com o código e para o gerente da loja. */
export default async function ContagemEstoquePage({ params, searchParams }: PageProps<"/auditoria/estoque/contagem/[id]">) {
  const [sessao, { id }, sp] = await Promise.all([exigirAcesso("/auditoria/estoque/contagem"), params, searchParams]);
  const supabase = await createClient();
  const { data: a } = UUID.test(id) ? await supabase.from("aud_estoques").select("id, codigo").eq("id", id).maybeSingle() : { data: null };
  if (!a)
    return (
      <div className="rounded-xl border bg-card p-6 text-sm">
        <p className="font-medium">Auditoria não encontrada, ou você ainda não entrou nela.</p>
        <p className="mt-1 text-muted-foreground">Peça o código da auditoria para quem está auditando a loja.</p>
        <Link href="/auditoria/estoque/contagem" className="mt-3 inline-flex items-center gap-1 underline">
          <ArrowLeft className="size-4" aria-hidden /> Entrar com o código
        </Link>
      </div>
    );
  const link = `${await origemDoSistema()}/auditoria/estoque/contagem?c=${a.codigo}`;
  const qrSvg = await svgQr(link);
  return <AppContagem id={a.id} nomePadrao={sessao.nome} link={link} qrSvg={qrSvg} nova={sp.nova === "1"} />;
}
