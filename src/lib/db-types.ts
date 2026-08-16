// Hand-written row shapes. Once the project is linked you can replace this
// file with `supabase gen types typescript --linked > src/lib/db-types.ts`.

export type Role = "REP" | "OFFICE";
/** Payer workflow code — see `payer_types` table (e.g. MEDICARE, MEDICAID, COMMERCIAL). */
export type PayerType = string;
export type PayerTypeRecord = {
  code: string;
  display_name: string;
  sort_order: number;
  created_at?: string;
};
export type PatientStatus =
  | "ACTIVE"
  | "SUBMITTED"
  | "APPROVED"
  | "DENIED"
  | "DELIVERED"
  | "CLOSED";
export type TaskStatus =
  | "NOT_STARTED"
  | "IN_PROGRESS"
  | "AWAITING_SIGNATURE"
  | "DONE_PENDING_REVIEW"
  | "APPROVED"
  | "BLOCKED";
export type ResponsibleRole = "DOCTOR" | "PT" | "REP" | "FRONT_DESK" | "OFFICE";

export type AppUser = {
  id: string;
  full_name: string | null;
  email: string | null;
  roles: Role[];
  location: string | null;
  active: boolean;
  created_at: string;
};

export type Payer = {
  id: string;
  name: string;
  type: PayerType;
};

export type IntakeType = "REFERRAL" | "DIRECT";

export type Patient = {
  id: string;
  birth_date: string | null;
  first_name: string;
  last_name: string;
  payer_id: string;
  referral_source: string | null;
  assigned_rep_id: string | null;
  status: PatientStatus;
  /** REFERRAL = prior authorization applies (pre-ticket checklist runs).
   *  DIRECT = field-served, no prior auth in practice — checklist is skipped. */
  intake_type: IntakeType;
  /** Link to the patient's shared Drive folder (same links used in the tracker). */
  drive_folder_url: string | null;
  email: string | null;
  phone: string | null;
  address: string | null;
  city: string | null;
  state: string | null;
  zip: string | null;
  /** "Patient ID / Acct #" shown on the delivery ticket — optional external ID. */
  account_number: string | null;
  created_at: string;
};

export type TaskTemplate = {
  id: string;
  payer_type: PayerType;
  label: string;
  responsible_role: ResponsibleRole;
  required: boolean;
  default_order: number;
};

export type Task = {
  id: string;
  patient_id: string;
  template_id: string | null;
  label: string;
  responsible_role: ResponsibleRole;
  required: boolean;
  order_index: number;
  status: TaskStatus;
  link: string | null;
  start_date: string | null;
  due_date: string | null;
  priority: number | null;
  completed_by: string | null;
  completed_at: string | null;
  blocked_reason: string | null;
  /** Bounce / snooze: while > now(), task is hidden from Top 5 dashboard. */
  snoozed_until: string | null;
  created_at: string;
};

/** Append-only per-task note. Visible to anyone who can see the task. Never edited/deleted. */
export type TaskNote = {
  id: string;
  task_id: string;
  body: string;
  author_id: string | null;
  created_at: string;
};

export type NotificationType =
  | "TASK_STARTED"
  | "TASK_LINK_ADDED"
  | "TASK_SENT_FOR_SIGNATURE"
  | "TASK_SUBMITTED_FOR_REVIEW"
  | "TASK_APPROVED"
  | "TASK_NOTE_ADDED";

/** In-app notification. Stores IDs only; patient name is joined at render time under RLS. */
export type Notification = {
  id: string;
  recipient_id: string;
  actor_id: string | null;
  task_id: string | null;
  patient_id: string;
  type: NotificationType;
  task_label: string | null;
  read_at: string | null;
  created_at: string;
};

// ---------------------------------------------------------------------------
// Delivery Ticket Maker
// ---------------------------------------------------------------------------

export type DeliveryTicketFieldType = "TEXT" | "TEXTAREA" | "DROPDOWN" | "DATE" | "NUMBER" | "CHECKBOX";

/** Admin-configurable extra field on the ticket form — the swap-the-template mechanism. */
export type DeliveryTicketFieldDef = {
  id: string;
  label: string;
  field_key: string;
  field_type: DeliveryTicketFieldType;
  options: string[] | null;
  required: boolean;
  order_index: number;
  active: boolean;
  created_at: string;
};

export type DeliveryTicketStatus =
  | "DRAFT"
  | "SIGNED"
  | "PREPPED_FOR_INSURANCE"
  | "SUBMITTED"
  | "REJECTED"
  | "RESOLVED";

export type DeliveryMethod = "IN_PERSON" | "SHIPPED";
export type ResolutionOutcome = "PAID" | "DENIED" | "PARTIAL" | "WRITTEN_OFF";

export type DeliveryTicket = {
  id: string;
  patient_id: string;
  ticket_number: string | null;
  status: DeliveryTicketStatus;

  delivery_date: string | null;
  delivery_method: DeliveryMethod | null;
  tracking_number: string | null;
  submitted_at: string | null;

  patient_signature_name: string | null;
  patient_signature_relationship: string | null;
  patient_acknowledged: boolean;
  patient_signed_at: string | null;
  delivered_by_name: string | null;
  delivered_by_at: string | null;

  resolution_outcome: ResolutionOutcome | null;
  resolved_at: string | null;
  resolved_by: string | null;

  /** Values for the admin-configurable fields, keyed by field_key. */
  extra_fields: Record<string, string | number | boolean | null>;
  /** Snapshot of the field defs active when this ticket was created. */
  field_schema: Pick<DeliveryTicketFieldDef, "label" | "field_key" | "field_type" | "options" | "required">[];

  pdf_storage_path: string | null;

  created_by: string;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
};

export type NewOrRental = "NEW" | "RENTAL";

export type DeliveryTicketItem = {
  id: string;
  ticket_id: string;
  hcpcs_code: string | null;
  description: string;
  qty: number;
  serial_lot_number: string | null;
  new_or_rental: NewOrRental | null;
  order_index: number;
};

export type DeliveryTicketEventType =
  | "CREATED"
  | "EDITED"
  | "SIGNED"
  | "PREPPED"
  | "SUBMITTED"
  | "RESOLVED"
  | "EMAILED"
  | "PRINTED"
  | "FOLLOWED_UP"
  | "REJECTED"
  | "REVERTED";

/** Append-only per-ticket audit log. Never edited/deleted. */
export type DeliveryTicketEvent = {
  id: string;
  ticket_id: string;
  actor_id: string;
  event_type: DeliveryTicketEventType;
  detail: Record<string, unknown> | null;
  created_at: string;
};

// Minimal `Database` shape so the supabase-js generics know our tables.
export type Database = {
  public: {
    Tables: {
      app_users: { Row: AppUser; Insert: Partial<AppUser> & { id: string }; Update: Partial<AppUser> };
      payers:    { Row: Payer; Insert: Partial<Payer>; Update: Partial<Payer> };
      patients:  { Row: Patient; Insert: Partial<Patient>; Update: Partial<Patient> };
      task_templates: { Row: TaskTemplate; Insert: Partial<TaskTemplate>; Update: Partial<TaskTemplate> };
      tasks:     { Row: Task; Insert: Partial<Task>; Update: Partial<Task> };
      payer_types: { Row: PayerTypeRecord; Insert: Partial<PayerTypeRecord> & { code: string }; Update: Partial<PayerTypeRecord> };
      task_notes: { Row: TaskNote; Insert: Partial<TaskNote> & { task_id: string; body: string }; Update: Partial<TaskNote> };
      notifications: { Row: Notification; Insert: Partial<Notification> & { recipient_id: string; patient_id: string; type: NotificationType }; Update: Partial<Notification> };
      delivery_ticket_field_defs: { Row: DeliveryTicketFieldDef; Insert: Partial<DeliveryTicketFieldDef> & { label: string; field_key: string; field_type: DeliveryTicketFieldType; order_index: number }; Update: Partial<DeliveryTicketFieldDef> };
      delivery_tickets: { Row: DeliveryTicket; Insert: Partial<DeliveryTicket> & { patient_id: string; created_by: string }; Update: Partial<DeliveryTicket> };
      delivery_ticket_items: { Row: DeliveryTicketItem; Insert: Partial<DeliveryTicketItem> & { ticket_id: string; description: string }; Update: Partial<DeliveryTicketItem> };
      delivery_ticket_events: { Row: DeliveryTicketEvent; Insert: Partial<DeliveryTicketEvent> & { ticket_id: string; actor_id: string; event_type: DeliveryTicketEventType }; Update: Partial<DeliveryTicketEvent> };
    };
    Views: Record<string, never>;
    Functions: {
      insert_task_notification: {
        Args: {
          p_recipient_id: string;
          p_task_id: string;
          p_patient_id: string;
          p_type: NotificationType;
          p_task_label?: string | null;
        };
        Returns: void;
      };
    };
    Enums: Record<string, never>;
  };
};
