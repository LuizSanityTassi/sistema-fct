import { sessaoPara } from "@/lib/auth/session";

/** Quem grava em Recursos Humanos: administrador e RH, com o módulo liberado. Outros papéis abrem algumas dessas telas só para ver. */
export const sessaoDoRh = (rota: `/rh/${string}`) => sessaoPara(rota, ["admin", "rh"]);
