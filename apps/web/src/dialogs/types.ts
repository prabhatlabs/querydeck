import type {
  MongoWriteOp,
  SavedQueryDefinition,
  SavedQueryPublic,
  SavedViewDefinition,
  SqlObjectKind,
  SqlWriteOp,
} from "@querydeck/types";

export const DIALOGS = [
  "newWorkspace",
  "editWorkspace",
  "confirm",
  "changePassword",
  "rotateEncryption",
  "alert",
  "roleScript",
  "mongoWrite",
  "sqlWrite",
  "sqlAddColumn",
  "sqlEditColumn",
  "sqlCreateTable",
  "sqlCreateSchema",
  "sqlCreateView",
  "sqlRenameTable",
  "sqlCreateIndex",
  "sqlAddForeignKey",
  "sqlAddConstraint",
  "sqlObjectDefinition",
  "mongoCreateCollection",
  "mongoCreateIndex",
  "mongoRenameCollection",
  "mongoDistinct",
  "sqlImport",
  "mongoImport",
  "schemaView",
  "openView",
  "saveView",
  "saveQuery",
  "shareView",
  "helpSearch",
  "deleteLogs",
] as const;

export type DialogType = (typeof DIALOGS)[number];

export type DialogPayloadMap = {
  newWorkspace: undefined;
  editWorkspace: { workspaceId: string };
  confirm: {
    title: string;
    description?: string;
    confirmLabel?: string;
    cancelLabel?: string;
    destructive?: boolean;
    onConfirm: () => void | Promise<void>;
  };
  changePassword: { force?: boolean };
  rotateEncryption: undefined;
  alert: { title: string; description?: string; okLabel?: string };
  roleScript: { workspaceId: string };
  mongoWrite: {
    workspaceId: string;
    db: string;
    collection: string;
    op: MongoWriteOp;
    initialFilter?: Record<string, unknown>;
    initialUpdate?: Record<string, unknown>;
    /** Called after a successful write so the caller can refresh find/count. */
    onSuccess?: () => void;
  };
  sqlWrite: {
    workspaceId: string;
    schema: string;
    table: string;
    op: SqlWriteOp;
    initialWhere?: Record<string, unknown>;
    initialRecord?: Record<string, unknown>;
    initialSet?: Record<string, unknown>;
    /** Called after a successful write so the caller can refresh data. */
    onSuccess?: () => void;
  };
  sqlAddColumn: {
    workspaceId: string;
    schema: string;
    table: string;
    onSuccess?: () => void;
  };
  sqlEditColumn: {
    workspaceId: string;
    schema: string;
    table: string;
    /** When omitted the dialog fetches the table columns and asks which one to edit. */
    from?: string;
    dataType?: string;
    nullable?: boolean;
    defaultValue?: string | null;
    onSuccess?: () => void;
  };
  sqlCreateTable: {
    workspaceId: string;
    schema: string;
    onSuccess?: (table: string) => void;
  };
  sqlCreateSchema: {
    workspaceId: string;
    onSuccess?: (schema: string) => void;
  };
  sqlCreateView: {
    workspaceId: string;
    schema: string;
    onSuccess?: (view: string) => void;
  };
  sqlRenameTable: {
    workspaceId: string;
    schema: string;
    table: string;
    onSuccess?: (newName: string) => void;
  };
  sqlCreateIndex: {
    workspaceId: string;
    schema: string;
    table: string;
    columns: string[];
    onSuccess?: () => void;
  };
  sqlAddForeignKey: {
    workspaceId: string;
    schema: string;
    table: string;
    columns: string[];
    onSuccess?: () => void;
  };
  sqlAddConstraint: {
    workspaceId: string;
    schema: string;
    table: string;
    columns: string[];
    onSuccess?: () => void;
  };
  sqlObjectDefinition: {
    workspaceId: string;
    schema: string;
    kind: SqlObjectKind;
    name: string;
    /** Function overload disambiguator (pg_get_function_identity_arguments). */
    identityArgs?: string;
    /** Table a trigger belongs to. */
    table?: string;
  };
  mongoCreateCollection: {
    workspaceId: string;
    db: string;
    onSuccess?: (collection: string) => void;
  };
  mongoCreateIndex: {
    workspaceId: string;
    db: string;
    collection: string;
    onSuccess?: () => void;
  };
  mongoRenameCollection: {
    workspaceId: string;
    db: string;
    collection: string;
    onSuccess?: (newName: string) => void;
  };
  mongoDistinct: {
    workspaceId: string;
    db: string;
    collection: string;
    /** Prefill the field input (e.g. from the hovered document column). */
    field?: string;
    /** Prefill the filter editor when the viewer's filter parses as an object. */
    filter?: Record<string, unknown>;
  };
  sqlImport: {
    workspaceId: string;
    schema: string;
    table: string;
    onSuccess?: () => void;
  };
  mongoImport: {
    workspaceId: string;
    db: string;
    collection: string;
    onSuccess?: () => void;
  };
  schemaView: {
    workspaceId: string;
    engine: "postgres" | "mongodb";
    schema?: string | null;
    db?: string | null;
  };
  openView: {
    workspaceId: string;
    onSelect: (definition: SavedViewDefinition) => void;
  };
  saveView: {
    workspaceId: string;
    definition: SavedViewDefinition;
  };
  saveQuery: {
    workspaceId: string;
    definition: SavedQueryDefinition;
    /** Set when editing an existing saved query instead of creating one. */
    savedQuery?: SavedQueryPublic;
    onSaved?: () => void;
  };
  shareView: { viewId: string };
  helpSearch: undefined;
  deleteLogs: undefined;
};

// Discriminated union so DialogHost can narrow payload by type.
export type OpenDialog = {
  [T in DialogType]: { id: string; type: T; payload: DialogPayloadMap[T] };
}[DialogType];
