WITH duplicados AS (
    UPDATE alerts a
       SET status = 'resolved', resolved_at = COALESCE(a.last_seen_at, a.created_at)
     WHERE a.status <> 'resolved'
       AND a.id < (SELECT max(b.id) FROM alerts b WHERE b.key = a.key AND b.status <> 'resolved')
    RETURNING 1
)
INSERT INTO migracao_limpeza (versao, tabela, motivo, linhas)
SELECT 21, 'alerts', 'alerta vivo duplicado fechado', count(*) FROM duplicados;

CREATE UNIQUE INDEX IF NOT EXISTS uq_alerts_key_vivo ON alerts (key) WHERE status <> 'resolved';
