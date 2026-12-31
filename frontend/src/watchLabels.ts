import { tr as t } from './locale'
export const watchLabels: Record<string, string> = {
  cpu: t('Высокая нагрузка на процессор', 'High CPU usage'),
  memory: t('Мало свободной памяти', 'High memory usage'),
  disk: t('Мало места на диске', 'Low disk space'),
  cpu_normal: t('Нагрузка на процессор снизилась', 'CPU usage back to normal'),
  memory_normal: t('Память в пределах порога', 'Memory usage back to normal'),
  disk_normal: t('Место на диске освободилось', 'Disk usage back to normal'),
  halted: t('Фоновый сбор остановлен', 'Background monitoring stopped'),
  unavailable: t('Не удалось получить замер', 'Reading failed'),
  restored: t('Сбор данных восстановлен', 'Monitoring restored'),
}
