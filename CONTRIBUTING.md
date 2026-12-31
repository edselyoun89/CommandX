# Разработка CommandX

## Ветки и выпуски

- `main` содержит проверенные версии. `develop` объединяет изменения до выпуска.
- Ответвляйте `feature/<задача>` или `fix/<задача>` от актуальной `develop`. Для объединения откройте pull request в `develop`. Опишите цель, риски, изменения данных и результаты проверок.
- Перед выпуском обновите [историю изменений](CHANGELOG.md), версию в клиенте и lock-файл. Проверьте обновление существующей установки и чистый запуск. Объедините `develop` с `main` после успешных проверок.
- Для выпуска создайте аннотированный тег формата `v0.1.0` на проверенном коммите `main`. Автоматизация сверяет версию клиента и извлекает описание из CHANGELOG. Исправления публикуются новым тегом. Старые теги не перемещаются.

## Локальная проверка

Запустите проект по [инструкции](README.md). На Windows команда `Check-CommandX.bat` устанавливает зависимости разработки, пересобирает клиент и запускает тесты с Chrome. В Linux после создания окружения выполните из корня проекта следующие команды.

```bash
source .venv/bin/activate
python -m pip install -r backend/requirements-dev.txt
python -m pip check
python -m ruff check backend
python backend/manage.py check
python backend/manage.py makemigrations --check --dry-run
npm ci --prefix frontend
npm run lint --prefix frontend
npm run build --prefix frontend
python -m playwright install chromium
BROWSER_CHANNEL=chromium BROWSER_TEST=1 python backend/manage.py test api
```

Браузерные проверки используют временную базу и изолированный профиль. Для снимков добавьте `CAPTURE_UI=1`. При изменении интерфейса проверьте русский и английский языки, обе темы, узкий экран, управление клавиатурой и уменьшенное движение.

## Данные

Не добавляйте в коммиты реальные адреса клиентов, файлы окружения, ключи, дампы базы и журналы. Проверяйте состав изменений командой `git diff --cached --stat`. Для сообщений об уязвимостях см. [SECURITY.md](SECURITY.md).
