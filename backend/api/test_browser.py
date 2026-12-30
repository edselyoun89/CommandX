"""Optional smoke test against an isolated database and an ephemeral browser profile."""

import os
import tempfile
import unittest
from pathlib import Path

from django.test import LiveServerTestCase, override_settings


@unittest.skipUnless(os.getenv('BROWSER_TEST') == '1', 'Run with BROWSER_TEST=1 after npm run build')
class BrowserSmoke(LiveServerTestCase):
    def test_workspace(self):
        from playwright.sync_api import sync_playwright

        with (
            tempfile.TemporaryDirectory() as root,
            override_settings(ALLOCATED_SERVERS_ROOT=Path(root)),
            sync_playwright() as driver,
        ):
            browser = driver.chromium.launch(
                channel=os.getenv('BROWSER_CHANNEL', 'chrome'), headless=True
            )
            page = browser.new_page()
            page.set_default_timeout(6500)
            errors = []
            page.on(
                'response',
                lambda response: (
                    errors.append(str(response.status) + ' ' + response.url)
                    if response.status >= 500
                    else None
                ),
            )
            page.on('pageerror', lambda e: errors.append(str(e)))
            page.route(
                '**/*',
                lambda route: (
                    route.continue_()
                    if route.request.url.startswith(self.live_server_url + '/')
                    else route.abort()
                ),
            )

            def inspect_layout(route):
                page.goto(self.live_server_url + route)
                page.locator('h1, [role=alert]').first.wait_for()
                page.evaluate('document.fonts.ready')
                page.wait_for_timeout(160)
                for w, h in [
                    (320, 680),
                    (360, 800),
                    (390, 844),
                    (430, 932),
                    (768, 1024),
                    (1024, 768),
                    (1366, 768),
                    (1440, 900),
                    (1920, 1080),
                    (2560, 1440),
                ]:
                    page.set_viewport_size({'width': w, 'height': h})
                    if page.evaluate('document.documentElement.scrollWidth > innerWidth + 2'):
                        errors.append(f'overflow: {route} {w}')
                    if (
                        os.getenv('CAPTURE_UI')
                        and w in (390, 1440)
                        and route
                        in (
                            '/billing',
                            '/billing/vps',
                            '/',
                            '/cloud/new',
                            '/cloud/2',
                            '/subscriptions',
                            '/profile',
                        )
                    ):
                        name = route.replace('/', '-') + '-' + page.locator('html').get_attribute('lang')
                        folder = Path(__file__).resolve().parents[2] / 'logs'
                        folder.mkdir(exist_ok=True)
                        page.screenshot(path=folder / f'ui{name}-{w}.png')
                page.set_viewport_size({'width': 1366, 'height': 768})

            try:
                inspect_layout('/')
                inspect_layout('/login')
                inspect_layout('/register')
                for field, value in [
                    ('username', 'smoketest'),
                    ('email', 'smoke@example.org'),
                    ('password', 'Px!7198Snow'),
                    ('password_confirm', 'Px!7198Snow'),
                ]:
                    page.fill('#' + field, value)
                page.click('button[type=submit]')
                page.wait_for_url('**/profile')
                page.get_by_role('link', name='Мои серверы', exact=True).last.click()
                page.locator('.dashboard-header button').click()
                page.locator('.type-btn').nth(1).click()
                page.locator('.allocated-server-form input').fill('Рабочая папка')
                page.click('.allocated-server-form button[type=submit]')
                page.get_by_text('Файловое пространство создано', exact=True).wait_for()
                page.goto(self.live_server_url + '/servers')
                page.locator('.server-card.allocated .btn-secondary').click()
                page.wait_for_url('**/spaces/*')
                page.get_by_text('README.txt', exact=True).first.wait_for()
                page.get_by_role('button', name='Файл', exact=True).click()
                page.fill('dialog input[name=name]', 'тест 01.txt')
                page.get_by_role('button', name='Создать', exact=True).click()
                page.get_by_text('тест 01.txt', exact=True).click()
                page.fill('dialog textarea', 'Привет, CommandX')
                page.get_by_role('button', name='Сохранить', exact=True).click()
                page.get_by_text('Файл сохранён').wait_for()
                page.get_by_text('тест 01.txt', exact=True).click()
                self.assertEqual(page.input_value('dialog textarea'), 'Привет, CommandX')
                page.keyboard.press('Escape')
                page.get_by_label('Выбрать тест 01.txt').check()
                page.once('dialog', lambda d: d.accept())
                page.get_by_role('button', name='Удалить · 1').click()
                page.get_by_text('тест 01.txt', exact=True).wait_for(state='hidden')
                page.goto(self.live_server_url + '/servers/create')
                page.click('.open-form-btn')
                for i, value in enumerate(
                    ['SSH demo', 'demo.example.org', '22', 'operator', 'offline-only']
                ):
                    page.locator('.server-form input').nth(i).fill(value)
                page.click('.server-form button[type=submit]')
                page.wait_for_url('**/servers')
                page.locator('.server-card:not(.allocated)').get_by_role(
                    'button', name='Открыть'
                ).click()
                page.wait_for_url('**/servers/*')
                page.locator('.console-input-form').wait_for()
                page.click('.test-btn')
                page.get_by_text('Добавьте проверенный ключ сервера', exact=False).first.wait_for()
                page.goto(self.live_server_url + '/spaces/1')
                page.get_by_text('README.txt', exact=True).first.wait_for()
                page.goto(self.live_server_url + '/cloud/new')
                page.fill('[name=hostname]', 'bot-01')
                page.locator('.size-choice').first.click()
                page.click('.build-grid button[type=submit]')
                page.get_by_role('button', name='Подтвердить').click()
                page.wait_for_url('**/cloud/2')
                page.fill('.console-input-form input', 'pwd')
                page.press('.console-input-form input', 'Enter')
                page.locator('.console-output .entry').wait_for()
                self.assertIn('/', page.locator('.console-output').inner_text())
                page.locator('.demo-commands').get_by_text('cat hello.txt', exact=True).click()
                page.locator('.console-output').get_by_text('CommandX · bot-01', exact=False).wait_for()
                page.get_by_role('button', name='Файлы', exact=True).click()
                page.get_by_text('hello.txt', exact=True).click()
                page.fill('dialog textarea', 'project/data/sample.txt')
                page.get_by_role('button', name='Сохранить', exact=True).click()
                page.get_by_text('Файл сохранён').wait_for()
                page.reload()
                page.get_by_text('hello.txt', exact=True).wait_for()
                page.get_by_role('button', name='Консоль', exact=True).click()
                page.locator('.demo-commands').get_by_text('cat hello.txt', exact=True).click()
                page.locator('.console-output').get_by_text(
                    'project/data/sample.txt', exact=False
                ).wait_for()
                self.assertNotIn(
                    'project/data/sample.txt',
                    page.evaluate("sessionStorage.getItem('console_history_2_allocated') || ''"),
                )
                page.goto(self.live_server_url + '/overview')
                page.locator('a.rental-row').get_by_text('bot-01', exact=True).wait_for()
                page.keyboard.press('Control+k')
                page.fill('dialog input[type=search]', 'bot-01')
                page.locator('dialog .choices a').first.wait_for()
                page.keyboard.press('Enter')
                page.wait_for_url('**/cloud/2')
                page.get_by_role('button', name='Остановить', exact=True).click()
                page.get_by_role('button', name='Подтвердить').click()
                page.get_by_role('button', name='Запустить', exact=True).click()
                page.get_by_role('button', name='Подтвердить').click()
                page.locator('.console-input-form').wait_for()
                page.goto(self.live_server_url + '/subscriptions')
                page.get_by_role('button', name='Выбрать PRO').click()
                page.get_by_role('button', name='Подтвердить').click()
                page.get_by_role('button', name='Продлить PRO').wait_for()
                page.goto(self.live_server_url + '/deposit')
                page.locator('main button.primary').click()
                page.get_by_role('button', name='Подтвердить').click()
                page.locator('.ledger').get_by_text('Пополнение', exact=True).wait_for()
                page.goto(self.live_server_url + '/security')
                page.get_by_role('button', name='Настроить').first.click()
                page.fill('input[type=password]', 'Px!7198Snow')
                page.click('button[type=submit]')
                page.locator('.security-page code').wait_for()
                self.assertTrue(page.locator('.security-page img').evaluate('el => el.naturalWidth > 0'))
                routes = [
                    '/cloud/new',
                    '/cloud',
                    '/cloud/2',
                    '/security',
                    '/',
                    '/profile',
                    '/servers',
                    '/servers/create',
                    '/subscriptions',
                    '/billing',
                    '/billing/vps',
                    '/transactions',
                    '/deposit',
                    '/admin',
                    '/overview',
                    '/activity',
                    '/monitoring',
                    '/spaces',
                    '/spaces/1',
                    '/servers/1',
                ]
                for route in routes:
                    inspect_layout(route)
                page.locator('.lang').click()
                page.get_by_role('heading', name='SSH demo').wait_for()
                page.locator('html[lang=en]').wait_for()
                page.click('.test-btn')
                page.get_by_text(
                    'Add the verified host key to known_hosts.', exact=False
                ).first.wait_for()
                for route in routes:
                    inspect_layout(route)
                page.goto(self.live_server_url + '/cloud/new')
                page.fill('[name=hostname]', 'draft-02')
                page.locator('.size-choice').last.click()
                page.reload()
                page.locator('[name=hostname]').wait_for()
                self.assertEqual(page.input_value('[name=hostname]'), 'draft-02')
                self.assertEqual(page.locator('.size-choice').last.get_attribute('aria-pressed'), 'true')
                page.goto(self.live_server_url + '/cloud/2')
                page.set_viewport_size({'width': 390, 'height': 844})
                page.get_by_role('button', name='End rental').click()
                page.get_by_role('button', name='Confirm').click()
                page.wait_for_url('**/spaces')
                page.get_by_role('link', name='bot-01').click()
                page.get_by_text('hello.txt', exact=True).click()
                self.assertEqual(page.input_value('dialog textarea'), 'project/data/sample.txt')
                page.keyboard.press('Escape')
                page.get_by_role('button', name='Open menu').click()
                page.locator('dialog').get_by_role('link', name='Plans').click()
                page.get_by_role('button', name='Renew PRO').wait_for()
                page.locator('.lang').click()
                page.locator('html[lang=ru]').wait_for()
                page.set_viewport_size({'width': 1366, 'height': 768})
                page.goto(self.live_server_url + '/profile')
                page.locator('.account-grid').wait_for()
                page.keyboard.press('Control+k')
                page.fill('dialog input[type=search]', 'SSH demo')
                page.keyboard.press('Enter')
                page.locator('.console-input-form').wait_for()
                page.locator('.profile-menu-toggle:visible').click()
                page.locator('.menu-item-danger').click()
                page.wait_for_url('**/login')
                page.fill('#username', 'smoketest')
                page.fill('#password', 'Px!7198Snow')
                page.click('button[type=submit]')
                page.wait_for_url('**/profile')
                self.assertEqual(errors, [])
            except Exception:
                print(page.url, page.locator('body').inner_text()[:420], errors)
                raise
            finally:
                browser.close()

    def test_checkout(self):
        # Exercise the hosted UI without external traffic, card data or real entitlements.
        from unittest.mock import patch

        from django.contrib.auth import get_user_model

        from .models import CheckoutOrder

        get_user_model().objects.create_user(
            username='client', password='TestForShop-692', is_staff=True
        )
        from playwright.sync_api import sync_playwright

        def confirmed(order):
            return {
                'id': 'browser-payment',
                'test': True,
                'status': 'succeeded',
                'paid': True,
                'recipient': {'account_id': '123'},
                'metadata': {'order_id': str(order.pk)},
                'amount': {'value': '200.00', 'currency': 'RUB'},
            }

        with (
            sync_playwright() as driver,
            override_settings(
                LOCAL_MODE=False,
                YOOKASSA_MODE='test',
                YOOKASSA_SHOP_ID='123',
                YOOKASSA_SECRET='test_browser',
                CHECKOUT_ORIGIN='https://panel.example.org',
            ),
            patch('api.yookassa.request', side_effect=confirmed),
        ):
            browser = driver.chromium.launch(
                channel=os.getenv('BROWSER_CHANNEL', 'chrome'), headless=True
            )
            page = browser.new_page()
            page.set_default_timeout(6000)
            page.route(
                '**/*',
                lambda route: (
                    route.continue_()
                    if route.request.url.startswith(self.live_server_url + '/')
                    else route.abort()
                ),
            )
            page.goto(self.live_server_url + '/login')
            page.fill('#username', 'client')
            page.fill('#password', 'TestForShop-692')
            page.click('button[type=submit]')
            page.wait_for_url('**/profile')
            page.goto(self.live_server_url + '/subscriptions')
            page.locator('.billing-page .plan-list .primary').click()
            page.locator('dialog input[type=checkbox]').check()
            page.locator('dialog button.primary').click()
            page.get_by_text('TEST · Оплачен').wait_for()

            page.goto(self.live_server_url + '/cloud')
            page.get_by_text('Выбрать PRO или PLUS').wait_for()
            browser.close()
        self.assertEqual(CheckoutOrder.objects.get().state, 'paid')
