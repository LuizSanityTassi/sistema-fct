// Desenho do cartaz e da etiqueta (sem estado): o editor usa na pré-visualização e na impressão. Os modelos de oferta
// (De/Por com %, leve mais, cliente, 2ª unidade, parcelado) seguem as dinâmicas comerciais comuns no varejo, no visual
// dos encartes da FCT.
import { barrasEan, barrasRetangulos } from "@/lib/cartazes/barras";
import { cartazFinal, dataBr, partesPreco, reais, tamanhos, textoValidade, type Ajustes, type ItemCartaz } from "@/lib/cartazes/regras";
import type * as React from "react";
import { cn } from "cn";

const fs = (n: number) => ({ ["--fs" as string]: n.toFixed(2) }) as React.CSSProperties;

/** Preço grande: R$ 12,90 (com o “POR” na frente, se tiver). */
function Tag({ valor, t, por, sufixo }: { valor: number; t: { preco: number; centavos: number }; por?: boolean; sufixo?: string }) {
  const p = partesPreco(valor);
  return (
    <div className="cz-tag">
      {por && <span className="cz-por">POR</span>}
      <span className="cz-rs" style={fs(Math.max(t.preco * 0.2, 3.2))}>
        R$
      </span>
      <span className="cz-int" style={fs(t.preco)}>
        {p.inteiro}
      </span>
      <span className="cz-cent-col">
        <span className="cz-cent" style={fs(t.centavos)}>
          ,{p.centavos}
        </span>
        {sufixo && <span className="cz-suf">{sufixo}</span>}
      </span>
    </div>
  );
}

export function Cartaz({ item, ajustes, hoje }: { item: ItemCartaz; ajustes: Ajustes; hoje: string }) {
  const fin = cartazFinal(item, ajustes);
  const o = fin.oferta;
  const comLinhas = o.modelo !== "padrao"; // modelo com linha ou selo a mais: o preço encolhe um pouco para caber
  const t = tamanhos(item, fin.chamada, fin.advertencias.length > 0, fin.precoGrande, comLinhas);
  const validade = fin.chamada || fin.de !== null || o.modelo !== "padrao" ? textoValidade(ajustes.validade) : "";
  return (
    <div className={cn("cz", `tema-${ajustes.tema}`)}>
      {fin.chamada && (
        <div className="cz-faixa" style={fs(t.chamada)}>
          {fin.chamada}
        </div>
      )}
      <div className="cz-corpo">
        <div className="cz-produto">
          <div className="cz-nome" style={fs(t.nome)}>
            {item.nome}
          </div>
          {fin.remedio && item.substancia && (
            <div className="cz-subst" style={fs(t.substancia)}>
              {item.substancia}
            </div>
          )}
          {item.complemento && (
            <div className="cz-compl" style={fs(t.complemento)}>
              {item.complemento}
            </div>
          )}
        </div>
        {item.preco !== null && (
          <div className="cz-preco">
            {o.modelo === "atacado" && (
              <>
                <div className="cz-linha">
                  UNIDADE <b>{reais(item.preco)}</b>
                </div>
                <div className="cz-pilula">A PARTIR DE {o.qtd} UNIDADES</div>
                <Tag valor={o.preco} t={t} sufixo="CADA" />
              </>
            )}
            {o.modelo === "cliente" && (
              <>
                <div className="cz-linha">
                  PREÇO REGULAR <b>{reais(item.preco)}</b>
                </div>
                <div className="cz-pilula">{o.rotulo}</div>
                <Tag valor={o.preco} t={t} />
              </>
            )}
            {o.modelo === "segunda" && (
              <>
                <Tag valor={item.preco} t={t} sufixo="A UNIDADE" />
                <div className="cz-caixa">
                  <span className="cz-caixa-pct">{o.pct}%</span>
                  <span>
                    DE DESCONTO NA 2ª UNIDADE
                    <br />
                    <b>A 2ª SAI POR {reais(o.preco)}</b>
                  </span>
                </div>
              </>
            )}
            {o.modelo === "parcelado" && (
              <>
                <div className="cz-linha">À VISTA</div>
                <Tag valor={item.preco} t={t} />
                <div className="cz-pilula">
                  OU {o.vezes}X DE {reais(o.parcela)} SEM JUROS
                </div>
              </>
            )}
            {(o.modelo === "padrao" || o.modelo === "desconto") && (
              <>
                {fin.de !== null && (
                  <div className="cz-de">
                    DE <s>{reais(fin.de)}</s>
                  </div>
                )}
                <div className="cz-com-selo">
                  <Tag valor={item.preco} t={t} por={fin.de !== null} />
                  {o.modelo === "desconto" && (
                    <div className="cz-selo">
                      <b>{o.pct}%</b>
                      <span>OFF</span>
                    </div>
                  )}
                </div>
              </>
            )}
            {fin.condicao && <div className="cz-cond">{fin.condicao}</div>}
          </div>
        )}
      </div>
      {fin.advertencias.length > 0 && (
        <div className="cz-adv" style={fs(t.advertencia)}>
          {fin.advertencias.map((a) => (
            <p key={a}>{a}</p>
          ))}
        </div>
      )}
      <div className="cz-rodape">
        {/* eslint-disable-next-line @next/next/no-img-element -- impressão: a imagem tem que estar pronta antes do print */}
        <img src="/marca/fct-logo.png" alt="Farmácias FCT" className="cz-logo" />
        <div className="cz-legal">
          {fin.remedio && (
            <p>
              Reg. ANVISA nº {item.registro} · {item.detentor}
            </p>
          )}
          {o.modelo === "parcelado" && <p>Total a prazo {reais(item.preco ?? 0)}, sem juros.</p>}
          {validade && <p>{validade}</p>}
          {fin.remedio && <p>Impresso em {dataBr(hoje)}.</p>}
        </div>
      </div>
    </div>
  );
}

/** EAN em barras (SVG), para conferir o preço com o leitor na gôndola. */
function Barras({ ean }: { ean: string }) {
  const b = barrasEan(ean);
  if (!b) return null;
  const n = b.modulos.length;
  return (
    <svg className="et-barras" viewBox={`0 0 ${n + 4} 30`} preserveAspectRatio="none" shapeRendering="crispEdges" aria-label={`EAN ${b.texto}`}>
      {barrasRetangulos(b.modulos).map((r) => (
        <rect key={r.x} x={r.x + 2} y={0} width={r.w} height={30} fill="#000" />
      ))}
    </svg>
  );
}

function ValorEt({ valor, classe }: { valor: number; classe?: string }) {
  const p = partesPreco(valor);
  return (
    <div className={cn("et-valor", classe)}>
      <span className="et-rs">R$</span>
      <span className="et-int">{p.inteiro}</span>
      <span className="et-cent">,{p.centavos}</span>
    </div>
  );
}

export function Etiqueta({ item, ajustes }: { item: ItemCartaz; ajustes: Ajustes }) {
  const fin = cartazFinal(item, ajustes);
  const o = fin.oferta;
  const ate = (fin.chamada || fin.de !== null || o.modelo !== "padrao") && dataBr(ajustes.validade) ? `até ${dataBr(ajustes.validade).slice(0, 5)}` : "";
  const duo = (o.modelo === "atacado" || o.modelo === "cliente") && item.preco !== null;
  const barras = ajustes.mostrarCodigo && barrasEan(item.ean) !== null;
  // condição da oferta (2ª unidade / parcelado): vai numa faixa amarela na largura toda, em letra grande
  const extra =
    o.modelo === "segunda" ? `2ª un. ${o.pct}% off: ${reais(o.preco)}` : o.modelo === "parcelado" ? `ou ${o.vezes}x ${reais(o.parcela)} s/ juros` : "";
  return (
    <div className={cn("et",`tema-${ajustes.tema}`, fin.lista && "et-lista", duo && "et-duo-modo")}>
      <div className="et-topo">{fin.chamada || (fin.lista ? "PREÇO" : "FCT")}</div>
      {duo ? (
        <div className="et-corpo et-corpo-duo">
          <div className="et-prod">
            <div className="et-nome">{item.nome}</div>
            {item.complemento && <div className="et-compl">{item.complemento}</div>}
          </div>
          <div className="et-duo">
            <div className="et-duo-a">
              <span className="et-duo-rot">{o.modelo === "atacado" ? "UNIDADE" : "PREÇO REGULAR"}</span>
              <ValorEt valor={item.preco!} classe="et-valor-p" />
            </div>
            <div className="et-duo-b">
              <span className="et-duo-rot">{o.modelo === "atacado" ? `A PARTIR DE ${o.qtd} UN. (CADA)` : o.rotulo}</span>
              <ValorEt valor={o.preco} classe="et-valor-p" />
            </div>
          </div>
        </div>
      ) : (
        <div className="et-corpo">
          <div className="et-prod">
            <div className="et-nome">{item.nome}</div>
            {fin.lista && item.substancia && <div className="et-subst">{item.substancia}</div>}
            {item.complemento && <div className="et-compl">{item.complemento}</div>}
            {fin.lista && (
              <div className="et-mini">
                Reg. {item.registro} · {item.detentor}
              </div>
            )}
          </div>
          <div className="et-preco">
            {fin.de !== null && (
              <div className="et-de-linha">
                {o.modelo === "desconto" && <span className="et-selo">-{o.pct}%</span>}
                <s className="et-de">{reais(fin.de)}</s>
              </div>
            )}
            {item.preco !== null && <ValorEt valor={item.preco} />}
            {!extra && ate && <div className="et-mini">{ate}</div>}
          </div>
        </div>
      )}
      {!duo && extra && (
        <div className="et-faixa">
          <span className="et-extra">{extra}</span>
          {ate && <span className="et-ate">{ate}</span>}
        </div>
      )}
      {ajustes.mostrarCodigo && (item.codigo || item.ean) && (
        <div className={cn("et-cod", barras && "et-cod-barras")}>
          {barras ? (
            <>
              <Barras ean={item.ean} />
              <span className="et-cod-txt">
                {item.codigo && <span>cód. {item.codigo}</span>}
                <span>{item.ean}</span>
              </span>
            </>
          ) : (
            <span>
              {item.codigo && `cód. ${item.codigo}`}
              {item.codigo && item.ean ? " · " : ""}
              {item.ean}
            </span>
          )}
        </div>
      )}
    </div>
  );
}

// Visual dos encartes da FCT: faixa vermelha com a chamada em amarelo, nome em caixa alta condensada, etiqueta de preço
// vermelha, condição em pílula amarela e o logo no rodapé. Medidas em cqmin (o lado menor de cada cartaz).
export const CSS_CARTAZES = `
.folhas { display: flex; flex-direction: column; align-items: center; gap: 24px; padding: 24px; zoom: var(--zoom, .6); }
.folha { width: 210mm; height: 296.8mm; background: #fff; color: #161213; box-shadow: 0 2px 14px rgba(0,0,0,.18); display: grid; overflow: hidden; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.folha-a4 { grid-template: 1fr / 1fr; }
.folha-a5 { grid-template-rows: 1fr 1fr; }
.folha-a6 { grid-template: 1fr 1fr / 1fr 1fr; }
.folha-etiqueta { grid-template-columns: repeat(3, 70mm); grid-template-rows: repeat(8, 37.1mm); }
.celula { position: relative; overflow: hidden; container-type: size; min-width: 0; min-height: 0; }
.folha:not(.folha-a4) .celula { outline: .25mm dashed #c9c9c9; outline-offset: -.125mm; }
.cz p, .et p { margin: 0; }
.cz { position: absolute; inset: 0; display: flex; flex-direction: column; font-family: var(--font-cartaz), "Arial Narrow", Arial, sans-serif; }
.cz-faixa { font-size: calc(var(--fs) * 1cqmin); background: #E30613; color: #F5C518; font-family: var(--font-display), "Arial Black", sans-serif; text-align: center; line-height: 1.02; padding: 3cqmin 4cqmin 3.6cqmin; letter-spacing: .01em; text-wrap: balance; text-shadow: 0 .45cqmin 0 #8d0410, 0 .9cqmin 0 #6a020b; }
.cz-corpo { flex: 1; min-height: 0; display: flex; flex-direction: column; justify-content: safe center; gap: 2.4cqmin; padding: 3cqmin 6cqmin 2cqmin; }
.cz-produto { text-align: center; }
.cz-nome { font-size: calc(var(--fs) * 1cqmin); font-weight: 900; text-transform: uppercase; line-height: .95; overflow-wrap: break-word; text-wrap: balance; display: -webkit-box; -webkit-line-clamp: 4; -webkit-box-orient: vertical; overflow: hidden; }
.cz-subst { font-size: calc(var(--fs) * 1cqmin); font-weight: 800; text-transform: uppercase; line-height: 1; margin-top: 1.2cqmin; }
.cz-compl { font-size: calc(var(--fs) * 1cqmin); font-weight: 700; text-transform: uppercase; color: #3d3536; margin-top: 1.2cqmin; line-height: 1.05; }
.cz-preco { display: flex; flex-direction: column; align-items: center; gap: 1.6cqmin; }
.cz-de { font-weight: 800; font-size: 6cqmin; line-height: 1; }
.cz-de s { text-decoration-color: #E30613; text-decoration-thickness: .7cqmin; }
.cz-tag { display: flex; align-items: flex-start; background: #E30613; color: #fff; border-radius: 3cqmin; padding: 1.2cqmin 5cqmin 2.2cqmin; font-family: var(--font-display), "Arial Black", sans-serif; line-height: .9; box-shadow: 0 1.2cqmin 0 #8d0410; }
.cz-por { align-self: center; font-family: var(--font-cartaz), sans-serif; font-weight: 900; font-size: 5cqmin; margin-right: 2.4cqmin; }
.cz-rs { font-size: calc(var(--fs) * 1cqmin); margin-top: 2.5cqmin; margin-right: 1cqmin; }
.cz-int { font-size: calc(var(--fs) * 1cqmin); letter-spacing: -.02em; }
.cz-cent { font-size: calc(var(--fs) * 1cqmin); margin-top: 1.6cqmin; }
.cz-cent-col { display: flex; flex-direction: column; align-items: flex-start; }
.cz-suf { font-family: var(--font-cartaz), sans-serif; font-weight: 900; font-size: 3.4cqmin; line-height: 1; letter-spacing: .02em; margin-top: 2.4cqmin; white-space: nowrap; }
.cz-linha { font-weight: 800; font-size: 5cqmin; line-height: 1; text-transform: uppercase; }
.cz-linha b { font-weight: 900; font-size: 6.4cqmin; margin-left: 1cqmin; }
.cz-pilula { background: #161213; color: #F5C518; font-weight: 900; text-transform: uppercase; font-size: 4.6cqmin; line-height: 1; padding: 1.1cqmin 3.4cqmin; border-radius: 99cqmin; text-align: center; }
.cz-com-selo { position: relative; display: flex; }
.cz-selo { position: absolute; right: -6cqmin; top: -9cqmin; width: 17cqmin; height: 17cqmin; border-radius: 50%; background: #F5C518; color: #E30613; display: flex; flex-direction: column; align-items: center; justify-content: center; line-height: .9; transform: rotate(-8deg); box-shadow: 0 .8cqmin 0 #b38f00; }
.cz-selo b { font-family: var(--font-display), "Arial Black", sans-serif; font-weight: 400; font-size: 6cqmin; }
.cz-selo span { font-weight: 900; font-size: 3.6cqmin; }
.cz-caixa { display: flex; align-items: center; gap: 2.4cqmin; background: #161213; color: #fff; border-radius: 2cqmin; padding: 1.4cqmin 3cqmin; font-weight: 800; font-size: 3.8cqmin; line-height: 1.12; text-transform: uppercase; }
.cz-caixa b { color: #F5C518; font-weight: 900; font-size: 4.4cqmin; }
.cz-caixa-pct { font-family: var(--font-display), "Arial Black", sans-serif; font-size: 10cqmin; color: #F5C518; line-height: .9; }
.cz-cond { background: #F5C518; color: #161213; font-weight: 900; text-transform: uppercase; font-size: 4.2cqmin; line-height: 1; padding: 1cqmin 3.4cqmin; border-radius: 99cqmin; }
.cz-adv { font-size: calc(var(--fs) * 1cqmin); margin: 0 4cqmin 2cqmin; background: #161213; color: #fff; padding: 1.6cqmin 2.4cqmin; border-radius: 1.4cqmin; font-weight: 800; line-height: 1.12; text-align: center; }
.cz-adv p + p { margin-top: .6cqmin; }
.cz-rodape { display: flex; align-items: flex-end; gap: 3cqmin; padding: 0 4cqmin 3cqmin; }
.cz-logo { height: 12cqmin; width: auto; flex-shrink: 0; }
.cz-legal { flex: 1; display: flex; flex-direction: column; gap: .5cqmin; font-size: 2.7cqmin; line-height: 1.2; font-weight: 700; color: #3d3536; text-align: right; }
.tema-amarelo.cz { background: #F5C518; }
.tema-amarelo .cz-faixa { color: #fff; }
.tema-amarelo .cz-cond, .tema-amarelo .cz-selo { background: #161213; color: #F5C518; box-shadow: none; }
.tema-amarelo .cz-compl, .tema-amarelo .cz-legal { color: #161213; }
.tema-preto.cz { background: #161213; color: #fff; }
.tema-preto .cz-faixa { background: #F5C518; color: #161213; text-shadow: none; }
.tema-preto .cz-compl, .tema-preto .cz-legal { color: #e4e0e0; }
.tema-preto .cz-de s { text-decoration-color: #F5C518; }
.tema-preto .cz-tag { background: #F5C518; color: #161213; box-shadow: 0 1.2cqmin 0 #8a6d00; }
.tema-preto .cz-pilula, .tema-preto .cz-caixa { background: #F5C518; color: #161213; }
.tema-preto .cz-caixa b, .tema-preto .cz-caixa-pct { color: #E30613; }
.tema-preto .cz-cond, .tema-preto .cz-selo { background: #E30613; color: #fff; box-shadow: none; }
.tema-preto .cz-adv { background: #fff; color: #161213; }
.tema-preto .cz-logo { background: #fff; border-radius: 1.6cqmin; padding: .8cqmin; }
@container (orientation: landscape) {
  .cz-corpo { flex-direction: row; align-items: center; gap: 4cqmin; padding: 3cqmin 5cqmin 1.5cqmin; }
  .cz-produto { flex: 1 1 0; min-width: 0; text-align: left; }
  .cz-preco { flex: 1 1 0; min-width: 0; }
  .cz-nome, .cz-subst, .cz-compl { font-size: calc(var(--fs) * .8cqmin); }
  .cz-rs, .cz-int, .cz-cent { font-size: calc(var(--fs) * .66cqmin); }
  .cz-tag { padding-left: 4cqmin; padding-right: 4cqmin; }
  .cz-selo { right: -4cqmin; top: -10cqmin; }
  .cz-logo { height: 15cqmin; }
}
.et { position: absolute; inset: 0; display: flex; flex-direction: column; font-family: var(--font-cartaz), "Arial Narrow", Arial, sans-serif; color: #161213; }
.et-topo { background: #E30613; color: #F5C518; font-family: var(--font-display), "Arial Black", sans-serif; font-size: 7.5cqmin; line-height: 1; padding: 1.4cqmin 3cqmin; letter-spacing: .03em; white-space: nowrap; overflow: hidden; }
.et-corpo { flex: 1; min-height: 0; display: flex; gap: 2cqmin; padding: 2cqmin 3cqmin 1cqmin; }
.et-prod { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: .8cqmin; }
.et-nome { font-weight: 900; text-transform: uppercase; font-size: 10.5cqmin; line-height: .98; display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; overflow-wrap: anywhere; }
.et-subst { font-weight: 800; font-size: 6.4cqmin; text-transform: uppercase; line-height: 1; }
.et-compl { font-weight: 700; font-size: 6cqmin; text-transform: uppercase; line-height: 1.05; color: #3d3536; }
.et-mini { font-size: 5.6cqmin; font-weight: 700; line-height: 1.1; color: #3d3536; }
.et-preco { display: flex; flex-direction: column; align-items: flex-end; justify-content: center; flex-shrink: 0; }
.et-de { font-size: 7cqmin; font-weight: 800; text-decoration-color: #E30613; }
.et-valor { display: flex; align-items: flex-start; color: #E30613; font-family: var(--font-display), "Arial Black", sans-serif; line-height: .9; }
.et-lista .et-valor { color: #161213; }
.et-rs { font-size: 8.5cqmin; margin-top: 2cqmin; margin-right: .6cqmin; }
.et-int { font-size: 33cqmin; letter-spacing: -.02em; }
.et-cent { font-size: 13.5cqmin; margin-top: 1.2cqmin; }
.et-de-linha { display: flex; align-items: center; gap: 1.6cqmin; }
.et-selo { background: #E30613; color: #fff; font-weight: 900; font-size: 5.6cqmin; line-height: 1; padding: .6cqmin 1.4cqmin; border-radius: 99cqmin; }
.et-faixa { display: flex; align-items: center; justify-content: space-between; gap: 2cqmin; margin: 0 3cqmin 1cqmin; padding: .8cqmin 2cqmin; background: #F5C518; border-radius: 1.2cqmin; }
.et-extra { font-size: 8cqmin; font-weight: 900; line-height: 1.05; white-space: nowrap; text-transform: uppercase; }
.et-ate { font-size: 6.4cqmin; font-weight: 800; line-height: 1.05; white-space: nowrap; text-transform: uppercase; }
.et-corpo-duo { flex-direction: column; gap: 1cqmin; padding-bottom: .6cqmin; }
.et-duo-modo .et-nome { font-size: 8.6cqmin; -webkit-line-clamp: 2; }
.et-duo { display: grid; grid-template-columns: 1fr 1.25fr; border: .5cqmin solid #161213; border-radius: 1.2cqmin; overflow: hidden; }
.et-duo > div { display: flex; flex-direction: column; justify-content: center; padding: .8cqmin 1.8cqmin 1cqmin; min-width: 0; }
.et-duo-b { background: #F5C518; border-left: .5cqmin solid #161213; }
.et-duo-rot { font-size: 4.4cqmin; font-weight: 900; line-height: 1.05; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.et-duo-a .et-valor { color: #161213; }
.et-valor-p .et-rs { font-size: 5cqmin; margin-top: 1cqmin; }
.et-valor-p .et-int { font-size: 16cqmin; }
.et-valor-p .et-cent { font-size: 7.5cqmin; margin-top: .6cqmin; }
.et-cod-barras { display: flex; align-items: center; gap: 2.4cqmin; overflow: visible; }
.et-barras { width: 94cqmin; height: 12cqmin; flex-shrink: 0; }
.et-cod-txt { display: flex; flex-direction: column; line-height: 1.1; min-width: 0; overflow: hidden; }
.et.tema-amarelo .et-topo { background: #F5C518; color: #161213; }
.et.tema-preto .et-topo { background: #161213; color: #F5C518; }
.et.et-lista .et-topo { background: #161213; color: #fff; }
.et-cod { font-size: 5.6cqmin; font-weight: 700; color: #3d3536; padding: 0 3cqmin 1.4cqmin; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
@page { size: A4 portrait; margin: 0; }
@media print {
  html, body { background: #fff !important; }
  .nao-imprimir { display: none !important; }
  .folhas { display: block; padding: 0; zoom: 1; }
  .folha { box-shadow: none; break-after: page; }
  .folha:last-child { break-after: auto; }
}
`;
