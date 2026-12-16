/** Editable incident fields; start and end are "YYYY-MM-DDTHH:mm" UTC wall time (datetime-local). */
export interface IncidentDraft {
  service: string;
  start: string;
  end: string;
  symptom: string;
}
