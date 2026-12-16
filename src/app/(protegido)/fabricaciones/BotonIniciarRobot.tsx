"use client";

import { solicitarRobotFabricacionAction } from "./actions";

/**
 * Botón "Iniciar Fabricaciones" (16/12, a pedido de Mariluz): manda la señal
 * para que el robot de Hiopos revise YA si hay fabricaciones pendientes, en
 * vez de esperar su ciclo automático (hasta 3 minutos). Mismo espíritu que
 * el botón "Iniciar" de la página de Pedidos del Banco de Facturas: acá no
 * se abre ningún navegador ni se registra nada — solo se avisa, y el robot
 * (que ya está corriendo en la PC, dentro del vigilante) lo recoge solo.
 */
export default function BotonIniciarRobot() {
  return (
    <form action={solicitarRobotFabricacionAction}>
      <button type="submit" className="btn-secondary">
        ▶ Iniciar Fabricaciones
      </button>
    </form>
  );
}
