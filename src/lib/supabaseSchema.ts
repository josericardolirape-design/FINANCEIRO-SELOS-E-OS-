import AUDITORIA_OS_SQL from '../../supabase/auditoria_os.sql?raw';

export function getSupabaseAuditoriaSql(): string {
  return AUDITORIA_OS_SQL;
}

export function downloadSupabaseAuditoriaSql(): void {
  const blob = new Blob([AUDITORIA_OS_SQL], {
    type: 'application/sql;charset=utf-8',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'auditoria_os_supabase.sql';
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
