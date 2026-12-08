package database

import (
	"context"

	"gorm.io/gorm"
)

const (
	TravaDeUsuarios  int64 = 8274524
	TravaDeEnderecos int64 = 8274525
)

func TransacaoComTrava(ctx context.Context, trava int64, fn func(tx *gorm.DB) error) error {
	if DB == nil {
		return ErrBancoIndisponivel
	}
	return DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := tx.Exec("SELECT pg_advisory_xact_lock(?)", trava).Error; err != nil {
			return err
		}
		return fn(tx)
	})
}
