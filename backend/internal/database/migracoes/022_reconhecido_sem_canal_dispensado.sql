WITH dispensados AS (
    UPDATE alerts SET delivery = 'dispensado', next_attempt_at = NULL
     WHERE status = 'acked' AND delivery = 'sem_canal'
    RETURNING id
), linhas AS (
    UPDATE alert_deliveries d
       SET status = 'dispensado', next_attempt_at = NULL, updated_at = now()
      FROM dispensados x
     WHERE d.alert_id = x.id AND d.status = 'sem_canal'
    RETURNING 1
)
INSERT INTO migracao_limpeza (versao, tabela, motivo, linhas)
SELECT 22, 'alerts', 'alerta reconhecido sem canal dispensado', count(*) FROM dispensados;
