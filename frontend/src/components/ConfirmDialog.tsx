import { tr } from '../locale'
import { Modal } from '../ui'
export default function ConfirmDialog({
  isOpen,
  title,
  message,
  confirmText = tr('Подтвердить', 'Confirm'),
  cancelText = tr('Отмена', 'Cancel'),
  onConfirm,
  onCancel,
  type = 'warning',
}: {
  isOpen: boolean
  title: string
  message: string
  confirmText?: string
  cancelText?: string
  onConfirm: () => void
  onCancel: () => void
  type?: 'warning' | 'danger' | 'info'
}) {
  return isOpen ? (
    <Modal title={title} close={onCancel}>
      <p className="preserve">{message}</p>
      <div className="actions">
        <button onClick={onCancel}>{cancelText}</button>
        <button className={type === 'danger' ? 'danger' : 'primary'} onClick={onConfirm}>
          {confirmText}
        </button>
      </div>
    </Modal>
  ) : null
}
