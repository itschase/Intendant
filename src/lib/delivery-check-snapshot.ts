import type { DeliveryDiagnosticPublication, DeliveryDiagnosticsResponse } from '../../shared/delivery-diagnostics';
import { observedDeliveryEvidence } from './studio-delivery-review';

export const DELIVERY_CHECK_TIMEOUT_MS = 15_000;
type Record = DeliveryDiagnosticPublication;

export type StudioDeliveryChange =
  | { kind: 'changed'; previous: Record; current: Record }
  | { kind: 'first-seen'; current: Record }
  | { kind: 'left-window'; previous: Record };

export type DeliveryCheckSnapshot = {
  data: DeliveryDiagnosticsResponse;
  checkedAt: string;
  changes: StudioDeliveryChange[] | null;
};

export function compareStudioDelivery(previous: readonly Record[], current: readonly Record[]): StudioDeliveryChange[] {
  const comparable = (records: readonly Record[]) => new Map(records.flatMap(record => {
    const evidence = observedDeliveryEvidence(record);
    return evidence ? [[record.id, { record, evidence }] as const] : [];
  }));
  const earlier = comparable(previous);
  const next = comparable(current);
  const previousIds = new Set(previous.map(record => record.id));
  const currentIds = new Set(current.map(record => record.id));
  const result: StudioDeliveryChange[] = [];
  for (const [id, item] of next) {
    const before = earlier.get(id);
    if (!before && !previousIds.has(id)) result.push({ kind: 'first-seen', current: item.record });
    else if (before && before.evidence !== item.evidence) result.push({ kind: 'changed', previous: before.record, current: item.record });
  }
  for (const [id, item] of earlier) {
    if (!currentIds.has(id)) result.push({ kind: 'left-window', previous: item.record });
  }
  return result;
}

export function buildDeliveryCheckSnapshot(data: DeliveryDiagnosticsResponse, previous?: DeliveryCheckSnapshot): DeliveryCheckSnapshot {
  return {
    data,
    checkedAt: new Date().toISOString(),
    changes: previous?.data.guildId === data.guildId
      ? compareStudioDelivery(previous.data.studio.publications, data.studio.publications)
      : null,
  };
}
