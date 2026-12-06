export type ExampleTicketStatus = 'open' | 'claimed' | 'closed';

export interface ExampleTicket {
  readonly reference: string;
  readonly subject: string;
  readonly status: ExampleTicketStatus;
}

export interface ExampleTicketQueueState {
  readonly guildId: string;
  readonly nextNumber: number;
  readonly tickets: readonly ExampleTicket[];
}

export type ExampleTicketAction =
  | { guildId: string; type: 'open' }
  | { guildId: string; type: 'claim' | 'close' | 'reopen'; reference: string };

export const EXAMPLE_TICKET_LIMIT = 12;

function makeTicket(guildId: string, number: number, subject: string, status: ExampleTicketStatus): ExampleTicket {
  return { reference: 'EXAMPLE:' + guildId + ':TICKET:' + number, subject, status };
}

export function createExampleTicketQueue(guildId: string): ExampleTicketQueueState {
  return {
    guildId,
    nextNumber: 4,
    tickets: [
      makeTicket(guildId, 1, 'Example setup question', 'open'),
      makeTicket(guildId, 2, 'Example dashboard question', 'claimed'),
      makeTicket(guildId, 3, 'Example resolved question', 'closed'),
    ],
  };
}

const transition: Record<Exclude<ExampleTicketAction['type'], 'open'>, Partial<Record<ExampleTicketStatus, ExampleTicketStatus>>> = {
  claim: { open: 'claimed' },
  close: { claimed: 'closed' },
  reopen: { closed: 'open' },
};

export function updateExampleTicketQueue(state: ExampleTicketQueueState, action: ExampleTicketAction): ExampleTicketQueueState {
  if (action.guildId !== state.guildId) return state;
  if (action.type === 'open') {
    if (state.tickets.length >= EXAMPLE_TICKET_LIMIT) return state;
    return {
      ...state,
      nextNumber: state.nextNumber + 1,
      tickets: [...state.tickets, makeTicket(state.guildId, state.nextNumber, 'Example support question ' + state.nextNumber, 'open')],
    };
  }
  const ticket = state.tickets.find(({ reference }) => reference === action.reference);
  if (!ticket) return state;
  const nextStatus = transition[action.type][ticket.status];
  if (!nextStatus) return state;
  return {
    ...state,
    tickets: state.tickets.map((row) => row === ticket ? { ...ticket, status: nextStatus } : row),
  };
}
