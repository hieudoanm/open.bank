package repositories

import (
	"context"
	"fmt"
	"time"

	gocql "github.com/apache/cassandra-gocql-driver/v2"
	"github.com/google/uuid"
	"github.com/hieudoanm/open.bank.go/packages/server/transactions/internal/models"
)

type TransactionRepository struct {
	session *gocql.Session
}

func NewTransactionRepository(session *gocql.Session) *TransactionRepository {
	return &TransactionRepository{session: session}
}

// ListParams bounds a page of transaction history. AfterCreatedAt/AfterTransactionID
// are the clustering key of the last row of the previous page (nil for the first page).
type ListParams struct {
	Limit              int
	AfterCreatedAt     *time.Time
	AfterTransactionID *uuid.UUID
}

const (
	selectTransactionsFirstPage = `SELECT account_id, created_at, transaction_id, transfer_id, type, amount_cents, counterparty_account_id, status FROM transactions WHERE account_id = ? LIMIT ?`
	selectTransactionsAfter     = `SELECT account_id, created_at, transaction_id, transfer_id, type, amount_cents, counterparty_account_id, status FROM transactions WHERE account_id = ? AND (created_at, transaction_id) > (?, ?) LIMIT ?`

	insertTransaction = `INSERT INTO transactions (account_id, created_at, transaction_id, transfer_id, type, amount_cents, counterparty_account_id, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
	updateStatus      = `UPDATE transactions SET status = ? WHERE account_id = ? AND created_at = ? AND transaction_id = ?`

	selectMovement      = `SELECT transaction_id, account_id, created_at FROM transfer_movements WHERE transfer_id = ? AND movement = ?`
	selectMovementsByTx = `SELECT movement, transaction_id, account_id, created_at FROM transfer_movements WHERE transfer_id = ?`
	upsertMovement      = `INSERT INTO transfer_movements (transfer_id, movement, transaction_id, account_id, created_at) VALUES (?, ?, ?, ?, ?)`

	insertAudit = `INSERT INTO audit_events (service, day, timestamp, event_id, actor_user_id, action, resource_type, resource_id, correlation_id, metadata) VALUES ('transaction', ?, ?, ?, null, ?, 'transaction', ?, ?, ?)`
)

func cqlUUIDValue(id *uuid.UUID) any {
	if id == nil {
		return nil
	}
	return gocql.UUID(*id)
}

// ListByAccount returns up to params.Limit transactions for an account, newest
// first, ordered by (created_at, transaction_id) descending.
func (r *TransactionRepository) ListByAccount(ctx context.Context, accountID uuid.UUID, params ListParams) ([]models.Transaction, error) {
	var (
		iter *gocql.Iter
	)
	if params.AfterCreatedAt != nil && params.AfterTransactionID != nil {
		iter = r.session.Query(selectTransactionsAfter, gocql.UUID(accountID), *params.AfterCreatedAt, gocql.UUID(*params.AfterTransactionID), params.Limit).
			WithContext(ctx).Consistency(gocql.Quorum).Iter()
	} else {
		iter = r.session.Query(selectTransactionsFirstPage, gocql.UUID(accountID), params.Limit).
			WithContext(ctx).Consistency(gocql.Quorum).Iter()
	}

	var out []models.Transaction
	for {
		var t models.Transaction
		var accountID, transactionID, counterpartyAccountID gocql.UUID
		var transferID *gocql.UUID
		if !iter.Scan(&accountID, &t.CreatedAt, &transactionID, &transferID, &t.Type, &t.AmountCents, &counterpartyAccountID, &t.Status) {
			break
		}
		t.AccountID = uuid.UUID(accountID)
		t.TransactionID = uuid.UUID(transactionID)
		t.CounterpartyAccountID = uuid.UUID(counterpartyAccountID)
		if transferID != nil {
			id := uuid.UUID(*transferID)
			t.TransferID = &id
		}
		out = append(out, t)
	}
	if err := iter.Close(); err != nil {
		return nil, fmt.Errorf("list transactions: %w", err)
	}
	return out, nil
}

func (r *TransactionRepository) InsertTransaction(ctx context.Context, t models.Transaction) error {
	var transferID any
	if t.TransferID != nil {
		transferID = cqlUUIDValue(t.TransferID)
	}
	if err := r.session.Query(insertTransaction, gocql.UUID(t.AccountID), t.CreatedAt, gocql.UUID(t.TransactionID), transferID, t.Type, t.AmountCents, gocql.UUID(t.CounterpartyAccountID), t.Status).
		WithContext(ctx).Consistency(gocql.Quorum).Exec(); err != nil {
		return fmt.Errorf("insert transaction: %w", err)
	}
	return nil
}

func (r *TransactionRepository) UpdateStatus(ctx context.Context, accountID uuid.UUID, createdAt time.Time, transactionID uuid.UUID, status string) error {
	if err := r.session.Query(updateStatus, status, gocql.UUID(accountID), createdAt, gocql.UUID(transactionID)).
		WithContext(ctx).Consistency(gocql.Quorum).Exec(); err != nil {
		return fmt.Errorf("update transaction status: %w", err)
	}
	return nil
}

// FindMovement returns the recorded movement for a transfer, or nil when the
// movement has not been projected yet.
func (r *TransactionRepository) FindMovement(ctx context.Context, transferID uuid.UUID, movement string) (*models.TransferMovement, error) {
	var m models.TransferMovement
	var transactionID, accountID gocql.UUID
	err := r.session.Query(selectMovement, gocql.UUID(transferID), movement).
		WithContext(ctx).Consistency(gocql.Quorum).
		Scan(&transactionID, &accountID, &m.CreatedAt)
	if err != nil {
		if err == gocql.ErrNotFound {
			return nil, nil
		}
		return nil, fmt.Errorf("find movement: %w", err)
	}
	m.TransferID = transferID
	m.Movement = movement
	m.TransactionID = uuid.UUID(transactionID)
	m.AccountID = uuid.UUID(accountID)
	return &m, nil
}

func (r *TransactionRepository) ListMovements(ctx context.Context, transferID uuid.UUID) ([]models.TransferMovement, error) {
	iter := r.session.Query(selectMovementsByTx, gocql.UUID(transferID)).
		WithContext(ctx).Consistency(gocql.Quorum).Iter()
	var out []models.TransferMovement
	for {
		var m models.TransferMovement
		var transactionID, accountID gocql.UUID
		if !iter.Scan(&m.Movement, &transactionID, &accountID, &m.CreatedAt) {
			break
		}
		m.TransferID = transferID
		m.TransactionID = uuid.UUID(transactionID)
		m.AccountID = uuid.UUID(accountID)
		out = append(out, m)
	}
	if err := iter.Close(); err != nil {
		return nil, fmt.Errorf("list movements: %w", err)
	}
	return out, nil
}

func (r *TransactionRepository) UpsertMovement(ctx context.Context, m models.TransferMovement) error {
	if err := r.session.Query(upsertMovement, gocql.UUID(m.TransferID), m.Movement, gocql.UUID(m.TransactionID), gocql.UUID(m.AccountID), m.CreatedAt).
		WithContext(ctx).Consistency(gocql.Quorum).Exec(); err != nil {
		return fmt.Errorf("upsert movement: %w", err)
	}
	return nil
}

func (r *TransactionRepository) WriteAudit(ctx context.Context, ev models.AuditEvent) error {
	if err := r.session.Query(insertAudit, ev.Day, ev.Timestamp, gocql.UUID(ev.EventID), ev.Action, gocql.UUID(ev.ResourceID), ev.CorrelationID, ev.Metadata).
		WithContext(ctx).Consistency(gocql.Quorum).Exec(); err != nil {
		return fmt.Errorf("insert audit event: %w", err)
	}
	return nil
}
