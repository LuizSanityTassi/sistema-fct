// Link de contratação: campos e documentos que a pessoa envia pelo link (sem login).
// Usado pela página pública (/contratar/[token]) e pela tela do RH (/rh/contratacoes).
import { randomBytes } from "node:crypto";
import { DOCUMENTO, type RegraArquivo } from "@/lib/arquivos/regras";

/** Quanto tempo o link fica valendo depois de criado. */
export const HORAS_VALIDADE_LINK = 72;

export type CampoContratacao = {
  nome: string;
  rotulo: string;
  max: number;
  obrigatorio: boolean;
  tipo?: "text" | "email" | "date" | "select";
  opcoes?: readonly string[];
  /** Vai para o cadastro do funcionário (coluna existente). Os demais ficam no envio e aparecem no RH. */
  noCadastro?: boolean;
};

const SIM_NAO = ["Sim", "Não"] as const;

export const CAMPOS_CONTRATACAO: readonly CampoContratacao[] = [
  { nome: "nome", rotulo: "Nome completo", max: 120, obrigatorio: true, noCadastro: true },
  { nome: "cpf", rotulo: "CPF", max: 14, obrigatorio: true, noCadastro: true },
  { nome: "raca_cor", rotulo: "Raça/Cor", max: 30, obrigatorio: true, tipo: "select", opcoes: ["Branca", "Preta", "Parda", "Amarela", "Indígena"], noCadastro: true },
  { nome: "rg", rotulo: "RG", max: 20, obrigatorio: true, noCadastro: true },
  { nome: "rg_emissor", rotulo: "Órgão emissor do RG", max: 20, obrigatorio: true, noCadastro: true },
  { nome: "rg_emissao", rotulo: "Data de emissão do RG", max: 10, obrigatorio: true, tipo: "date", noCadastro: true },
  { nome: "rg_uf", rotulo: "UF do RG", max: 2, obrigatorio: true, noCadastro: true },
  { nome: "data_nascimento", rotulo: "Data de nascimento", max: 10, obrigatorio: true, tipo: "date", noCadastro: true },
  { nome: "endereco", rotulo: "Endereço (rua)", max: 150, obrigatorio: true, noCadastro: true },
  { nome: "endereco_numero", rotulo: "Número", max: 20, obrigatorio: true, noCadastro: true },
  { nome: "bairro", rotulo: "Bairro", max: 80, obrigatorio: true, noCadastro: true },
  { nome: "cidade", rotulo: "Cidade", max: 80, obrigatorio: true, noCadastro: true },
  { nome: "uf", rotulo: "UF", max: 2, obrigatorio: true, noCadastro: true },
  { nome: "cep", rotulo: "CEP", max: 10, obrigatorio: true, noCadastro: true },
  { nome: "telefone", rotulo: "Seu celular", max: 30, obrigatorio: true, noCadastro: true },
  { nome: "email", rotulo: "Seu e-mail", max: 120, obrigatorio: true, tipo: "email", noCadastro: true },
  { nome: "contato_emergencia", rotulo: "Contato de emergência (nome, celular e grau de parentesco)", max: 200, obrigatorio: true },
  { nome: "vale_transporte", rotulo: "Vai precisar de Vale Transporte?", max: 3, obrigatorio: true, tipo: "select", opcoes: SIM_NAO },
  { nome: "inicio_imediato", rotulo: "Pode iniciar de imediato? (o início é de 1 a 2 dias úteis, por causa do exame admissional e da conta-salário)", max: 3, obrigatorio: true, tipo: "select", opcoes: SIM_NAO },
  { nome: "pis", rotulo: "PIS / PASEP / NIT", max: 20, obrigatorio: true, noCadastro: true },
  { nome: "nome_mae", rotulo: "Nome da mãe", max: 120, obrigatorio: true, noCadastro: true },
  { nome: "nome_pai", rotulo: "Nome do pai", max: 120, obrigatorio: true, noCadastro: true },
  { nome: "escolaridade", rotulo: "Escolaridade", max: 60, obrigatorio: true, tipo: "select", opcoes: ["Ensino Fundamental Incompleto", "Ensino Fundamental Completo", "Ensino Médio Incompleto", "Ensino Médio Completo", "Ensino Superior Incompleto", "Ensino Superior Completo", "Pós-graduação"], noCadastro: true },
  { nome: "estado_civil", rotulo: "Estado civil", max: 30, obrigatorio: true, tipo: "select", opcoes: ["Solteiro", "Casado", "União estável", "Divorciado", "Separado", "Viúvo"], noCadastro: true },
  { nome: "titulo_eleitor", rotulo: "Título eleitoral (número)", max: 20, obrigatorio: true, noCadastro: true },
  { nome: "titulo_zona", rotulo: "Zona", max: 10, obrigatorio: true, noCadastro: true },
  { nome: "titulo_secao", rotulo: "Seção", max: 10, obrigatorio: true, noCadastro: true },
  { nome: "cnh", rotulo: "CNH: número (se não tiver, deixe em branco)", max: 20, obrigatorio: false, noCadastro: true },
  { nome: "cnh_categoria", rotulo: "CNH: categoria", max: 5, obrigatorio: false, noCadastro: true },
  { nome: "cnh_emissao", rotulo: "CNH: data de emissão", max: 10, obrigatorio: false, tipo: "date", noCadastro: true },
  { nome: "cnh_vencimento", rotulo: "CNH: vencimento", max: 10, obrigatorio: false, tipo: "date", noCadastro: true },
  { nome: "reservista", rotulo: "Número de Registro de Alistamento (RA, homens)", max: 30, obrigatorio: false, noCadastro: true },
  { nome: "chave_pix", rotulo: "Chave PIX", max: 120, obrigatorio: true },
];


/** Documentos que a pessoa envia (foto ou PDF). */
export const DOCUMENTOS_CONTRATACAO = [
  { tipo: "rg_cpf", rotulo: "RG e CPF ou CNH", obrigatorio: true },
  { tipo: "comprovante_residencia", rotulo: "Comprovante de residência atualizado", obrigatorio: true },
  { tipo: "carteira_trabalho", rotulo: "Carteira de Trabalho", obrigatorio: true },
  { tipo: "pis", rotulo: "PIS", obrigatorio: true },
  { tipo: "titulo_eleitor", rotulo: "Título de eleitor", obrigatorio: true },
  { tipo: "reservista", rotulo: "Certificado de reservista", obrigatorio: false },
  { tipo: "foto", rotulo: "Foto recente com fundo claro (para o crachá)", obrigatorio: true },
] as const;

export type TipoDocumentoContratacao = (typeof DOCUMENTOS_CONTRATACAO)[number]["tipo"];

/** Foto ou PDF, até 8 MB cada um. */
export const ARQUIVO_CONTRATACAO: RegraArquivo = { ...DOCUMENTO, maximo: 8 * 1024 * 1024 };

export type ArquivoContratacao = { tipo: string; caminho: string; nome: string; tamanho: number; enviado_em: string };

/** Token difícil de adivinhar, para o link. */
export function novoTokenContratacao() {
  return randomBytes(24).toString("base64url");
}

export function linkContratacao(token: string) {
  const base = process.env.NEXT_PUBLIC_SITE_URL ?? "https://portal.farmaciafct.com.br";
  return `${base.replace(/\/$/, "")}/contratar/${token}`;
}

export function expiraEm(criadoEm: Date) {
  return new Date(criadoEm.getTime() + HORAS_VALIDADE_LINK * 3600 * 1000);
}

/** Campos do envio que viram valores do cadastro do funcionário (os que têm coluna). */
export function valoresDoEnvio(dados: Record<string, string>) {
  const out: Record<string, string> = {};
  for (const c of CAMPOS_CONTRATACAO) if (c.noCadastro && dados[c.nome]) out[c.nome] = dados[c.nome];
  // o que não tem coluna própria vai para as observações do cadastro
  const extras = [
    dados.chave_pix && `Chave PIX: ${dados.chave_pix}`,
    dados.contato_emergencia && `Contato de emergência: ${dados.contato_emergencia}`,
    dados.vale_transporte && `Vale transporte: ${dados.vale_transporte}`,
    dados.inicio_imediato && `Pode iniciar de imediato: ${dados.inicio_imediato}`,
  ].filter(Boolean);
  if (extras.length) out.observacoes = extras.join(" · ");
  return out;
}
