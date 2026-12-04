// Desenho do cartaz e da etiqueta (sem estado): o editor usa na pré-visualização e na impressão.
import { cartazFinal, dataBr, partesPreco, reais, tamanhos, textoValidade, type Ajustes, type ItemCartaz } from "@/lib/cartazes/regras";
import type * as React from "react";
import { cn } from "cn";

export function Cartaz({ item, ajustes, hoje }: { item: ItemCartaz; ajustes: Ajustes; hoje: string }) {
  const fin = cartazFinal(item, ajustes);
  const t = tamanhos(item, fin.chamada, fin.advertencias.length > 0);
  const p = item.preco !== null ? partesPreco(item.preco) : null;
  const validade = fin.chamada || fin.de !== null ? textoValidade(ajustes.validade) : "";
  const fs = (n: number) => ({ ["--fs" as string]: n.toFixed(2) }) as React.CSSProperties;
  return (
    <div className="cz">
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
        <div className="cz-preco">
          {fin.de !== null && (
            <div className="cz-de">
              DE <s>{reais(fin.de)}</s>
            </div>
          )}
          {p && (
            <div className="cz-tag">
              {fin.de !== null && <span className="cz-por">POR</span>}
              <span className="cz-rs" style={fs(Math.max(t.preco * 0.2, 3.2))}>
                R$
              </span>
              <span className="cz-int" style={fs(t.preco)}>
                {p.inteiro}
              </span>
              <span className="cz-cent" style={fs(t.centavos)}>
                ,{p.centavos}
              </span>
            </div>
          )}
          {fin.condicao && <div className="cz-cond">{fin.condicao}</div>}
        </div>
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
          {validade && <p>{validade}</p>}
          {fin.remedio && <p>Impresso em {dataBr(hoje)}.</p>}
        </div>
      </div>
    </div>
  );
}

export function Etiqueta({ item, ajustes }: { item: ItemCartaz; ajustes: Ajustes }) {
  const fin = cartazFinal(item, ajustes);
  const p = item.preco !== null ? partesPreco(item.preco) : null;
  const ate = (fin.chamada || fin.de !== null) && dataBr(ajustes.validade) ? `até ${dataBr(ajustes.validade).slice(0, 5)}` : "";
  return (
    <div className={cn("et", fin.lista && "et-lista")}>
      <div className="et-topo">{fin.chamada || (fin.lista ? "PREÇO" : "FCT")}</div>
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
          {fin.de !== null && <s className="et-de">{reais(fin.de)}</s>}
          {p && (
            <div className="et-valor">
              <span className="et-rs">R$</span>
              <span className="et-int">{p.inteiro}</span>
              <span className="et-cent">,{p.centavos}</span>
            </div>
          )}
          {ate && <div className="et-mini">{ate}</div>}
        </div>
      </div>
      {ajustes.mostrarCodigo && (item.codigo || item.ean) && (
        <div className="et-cod">
          {item.codigo && `cód. ${item.codigo}`}
          {item.codigo && item.ean ? " · " : ""}
          {item.ean}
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
.cz-cond { background: #F5C518; color: #161213; font-weight: 900; text-transform: uppercase; font-size: 4.2cqmin; line-height: 1; padding: 1cqmin 3.4cqmin; border-radius: 99cqmin; }
.cz-adv { font-size: calc(var(--fs) * 1cqmin); margin: 0 4cqmin 2cqmin; background: #161213; color: #fff; padding: 1.6cqmin 2.4cqmin; border-radius: 1.4cqmin; font-weight: 800; line-height: 1.12; text-align: center; }
.cz-adv p + p { margin-top: .6cqmin; }
.cz-rodape { display: flex; align-items: flex-end; gap: 3cqmin; padding: 0 4cqmin 3cqmin; }
.cz-logo { height: 12cqmin; width: auto; flex-shrink: 0; }
.cz-legal { flex: 1; display: flex; flex-direction: column; gap: .5cqmin; font-size: 2.7cqmin; line-height: 1.2; font-weight: 700; color: #3d3536; text-align: right; }
@container (orientation: landscape) {
  .cz-corpo { flex-direction: row; align-items: center; gap: 4cqmin; padding: 3cqmin 5cqmin 1.5cqmin; }
  .cz-produto { flex: 1 1 0; min-width: 0; text-align: left; }
  .cz-preco { flex: 1 1 0; min-width: 0; }
  .cz-nome, .cz-subst, .cz-compl { font-size: calc(var(--fs) * .8cqmin); }
  .cz-rs, .cz-int, .cz-cent { font-size: calc(var(--fs) * .66cqmin); }
  .cz-tag { padding-left: 4cqmin; padding-right: 4cqmin; }
  .cz-logo { height: 15cqmin; }
}
.et { position: absolute; inset: 0; display: flex; flex-direction: column; font-family: var(--font-cartaz), "Arial Narrow", Arial, sans-serif; color: #161213; }
.et-topo { background: #E30613; color: #F5C518; font-family: var(--font-display), "Arial Black", sans-serif; font-size: 7.5cqmin; line-height: 1; padding: 1.4cqmin 3cqmin; letter-spacing: .03em; white-space: nowrap; overflow: hidden; }
.et-lista .et-topo { background: #161213; color: #fff; }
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
.et-rs { font-size: 7cqmin; margin-top: 1.6cqmin; margin-right: .6cqmin; }
.et-int { font-size: 27cqmin; letter-spacing: -.02em; }
.et-cent { font-size: 11cqmin; margin-top: 1cqmin; }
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
