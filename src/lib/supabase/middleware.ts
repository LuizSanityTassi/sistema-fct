import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

// /api/conciliacao/agente não tem sessão de usuário: autentica pela chave do agente (X-Agente) dentro da própria rota.
// /vitrine: catálogo visual dos componentes com dados fictícios, só no ambiente local (a página dá 404 em produção).
// /api/cron: rotinas agendadas da Vercel, protegidas pelo CRON_SECRET na própria rota (sem sessão de usuário)
// /relogio/entrar: link do relógio da filial (confere o link na própria rota e entra com o login do relógio)
const ROTAS_PUBLICAS = ["/login", "/recuperar-senha", "/auth", "/contratar", "/relogio/entrar", "/api/conciliacao/agente", "/api/whatsapp/agente", "/api/cron", ...(process.env.NODE_ENV === "development" ? ["/vitrine"] : [])];

// Renova a sessão em cada request e protege as rotas privadas.
export async function updateSession(request: NextRequest) {
  let response = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) =>
            request.cookies.set(name, value),
          );
          response = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) =>
            response.cookies.set(name, value, options),
          );
        },
      },
    },
  );

  // confere a assinatura do token aqui mesmo, sem ir ao servidor de login a cada requisição; se o token venceu, renova
  const { data } = await supabase.auth.getClaims();
  const user = data?.claims ?? null;

  const path = request.nextUrl.pathname;
  const publica = ROTAS_PUBLICAS.some((r) => path === r || path.startsWith(r + "/"));

  /** Redireciona levando os cookies: se a sessão foi renovada neste pedido, a nova não se perde. */
  const redirecionar = (url: URL) => {
    const r = NextResponse.redirect(url);
    for (const c of response.cookies.getAll()) r.cookies.set(c);
    return r;
  };

  // Sem sessão em rota privada → manda para o login
  if (!user && !publica) {
    // chamada feita pela tela (sino, busca): a página de login no lugar da resposta só confundiria
    if (path.startsWith("/api/") && request.headers.get("sec-fetch-mode") !== "navigate") return NextResponse.json({ erro: "Seu login venceu. Entre de novo." }, { status: 401 });
    const url = request.nextUrl.clone();
    const destino = path + request.nextUrl.search;
    url.pathname = "/login";
    url.search = "";
    // volta para onde a pessoa ia depois do login (ex.: QR do equipamento); só caminhos internos
    if (path !== "/" && !path.startsWith("/api/")) url.searchParams.set("voltar", destino);
    return redirecionar(url);
  }
  // Já logado tentando ver o login → manda para o portal (tela de entrada). Menos quem o portal acabou de barrar por estar
  // desativado: a página não consegue apagar os cookies do login, e mandar de volta faria um vaivém até o token vencer.
  const barrado = path === "/login" && request.nextUrl.searchParams.get("erro") === "inativo";
  if (user && !barrado && (path === "/login" || path === "/")) {
    const url = request.nextUrl.clone();
    url.pathname = "/portal";
    return redirecionar(url);
  }

  return response;
}
