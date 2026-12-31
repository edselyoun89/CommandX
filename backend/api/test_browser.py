"""Optional smoke test against an isolated database and an ephemeral browser profile."""

import gc
import os
import tempfile
import unittest
from pathlib import Path

import paramiko
from django.core.servers.basehttp import ThreadedWSGIServer
from django.test import LiveServerTestCase, override_settings
from django.test.testcases import LiveServerThread


class JoinedServer(ThreadedWSGIServer):
    # Wait for the last request to release its DB handle, including cancelled fetches.
    daemon_threads = False


class JoinedLiveServerThread(LiveServerThread):
    server_class = JoinedServer


@unittest.skipUnless(os.getenv('BROWSER_TEST') == '1', 'Run with BROWSER_TEST=1 after npm run build')
class BrowserSmoke(LiveServerTestCase):
    server_thread_class = JoinedLiveServerThread

    @classmethod
    def setUpClass(cls):
        # Release cyclic references to request cursors after the live threads have exited.
        cls.addClassCleanup(gc.collect)
        super().setUpClass()

    def test_workspace(self):
        from django.core.cache import cache
        from django.urls import get_resolver
        from playwright.sync_api import sync_playwright

        cache.clear()
        self.addCleanup(cache.clear)
        # Bind the built client routes before isolating known_hosts in the temporary root.
        self.assertTrue(get_resolver().url_patterns)
        with (
            tempfile.TemporaryDirectory() as root,
            override_settings(ALLOCATED_SERVERS_ROOT=Path(root), PROJECT_ROOT=Path(root)),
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
                            '/overview',
                            '/servers',
                            '/billing',
                            '/billing/vps',
                            '/',
                            '/payments',
                            '/deposit',
                            '/login',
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
                self.assertNotIn('демо', page.locator('body').inner_text().lower())
                page.locator('.journey-step button').last.click()
                page.locator('.rent-check input').check()
                self.assertEqual(page.locator('.pick-price .chosen b').inner_text(), 'PRO')
                page.locator('.qty input').press('End')
                self.assertEqual(page.locator('.pick-price .chosen b').inner_text(), 'PLUS')
                stage = page.locator('.orbit-stage').element_handle()
                page.locator('header .enter').click()
                page.locator('#username').wait_for()
                page.locator('a[href="/register"]').first.click()
                page.locator('#password_confirm').wait_for()
                page.locator('header .brand').click()
                page.locator('.landing .hero').wait_for()
                self.assertTrue(stage.evaluate("el => el === document.querySelector('.orbit-stage')"))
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
                page.wait_for_url('**/overview')
                page.locator('.ops-sub a[href="/servers"]').click()
                page.locator('.dashboard-header button').click()
                page.locator('.type-btn').nth(1).click()
                page.locator('.allocated-server-form input').fill('Рабочая папка')
                page.click('.allocated-server-form button[type=submit]')
                page.get_by_text('Файловое пространство создано', exact=True).wait_for()
                page.goto(self.live_server_url + '/servers')
                page.locator('.server-card.allocated .btn-secondary').click()
                page.wait_for_url('**/spaces/*')
                page.get_by_role('button', name='Файл', exact=True).wait_for()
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
                    ['SSH workspace', 'Bot team', 'demo.example.org', '22', 'operator', 'offline-only']
                ):
                    field = ('name', 'project', 'host', 'port', 'username', 'password')[i]
                    page.locator(f'.server-form input[name={field}]').fill(value)
                page.locator('.host-identity .manual-key summary').click()
                public = paramiko.RSAKey.generate(2048)
                key_input = page.locator('.server-form [name=host_key]')
                imports = page.locator('.server-form input[type=file]')
                imports.set_input_files(
                    dict(
                        name='known_hosts',
                        mimeType='text/plain',
                        buffer=f'other.example.org ssh-rsa {public.get_base64()}'.encode(),
                    )
                )
                page.locator('.server-form [role=alert]').first.wait_for()
                imports.set_input_files(
                    dict(
                        name='known_hosts',
                        mimeType='text/plain',
                        buffer=f'demo.example.org ssh-rsa {public.get_base64()} host'.encode(),
                    )
                )
                page.get_by_text(public.fingerprint, exact=True).wait_for()
                key_input.fill('')
                page.click('.server-form button[type=submit]')
                page.wait_for_url('**/servers')
                page.locator('.server-card:not(.allocated)').get_by_role(
                    'button', name='Открыть'
                ).click()
                page.wait_for_url('**/servers/*')
                page.locator('.console-input-form').wait_for()
                page.click('.test-btn')
                page.get_by_text('Добавьте проверенный ключ сервера', exact=False).first.wait_for()
                page.goto(self.live_server_url + '/overview')
                page.locator('.star-host').click()
                page.locator('.star-host[aria-pressed=true]').wait_for()
                page.reload()
                page.locator('.star-host[aria-pressed=true]').wait_for()
                page.get_by_role('button', name='Bot team', exact=True).click()
                page.locator('.inbox-item').first.click()
                page.wait_for_url('**/servers/*?tab=diagnostics')
                page.locator('.diagnosis').wait_for()
                page.goto(self.live_server_url + '/spaces/1')
                page.get_by_role('button', name='Файл', exact=True).wait_for()
                page.goto(self.live_server_url + '/cloud')
                page.locator('.billing-page').wait_for()
                self.assertNotIn('демо', page.locator('body').inner_text().lower())
                page.goto(self.live_server_url + '/subscriptions')
                page.locator('.billing-page').wait_for()
                self.assertEqual(page.locator('.plan-list').count(), 1)
                page.locator('.plan-list button.primary').click()
                page.locator('dialog button.primary').click()
                page.keyboard.press('Escape')
                page.goto(self.live_server_url + '/deposit')
                page.fill('input[name=amount]', '0.009')
                self.assertTrue(page.locator('.billing-page form button.primary').is_disabled())
                page.fill('input[name=amount]', '500,50')
                page.locator('.billing-page form button.primary').click()
                self.assertIn('500,50', page.locator('dialog').inner_text())
                page.locator('dialog button.primary').click()
                page.locator('dialog button.primary').click()
                page.get_by_text('Баланс пополнен', exact=True).wait_for()
                page.locator('dialog a.primary').click()
                page.locator('.plan-list button.primary').click()
                page.locator('dialog .flow-method').last.click()
                page.locator('dialog button.primary').click()
                page.locator('dialog button.primary').click()
                page.get_by_text('PRO активен', exact=True).wait_for()
                page.locator('dialog a.primary').click()
                page.locator('.payment-entry').nth(1).wait_for()
                page.reload()
                page.get_by_text('Баланс · 300,50', exact=False).wait_for()
                page.goto(self.live_server_url + '/security')
                page.get_by_role('button', name='Настроить').first.click()
                page.fill('input[type=password]', 'Px!7198Snow')
                page.click('button[type=submit]')
                page.locator('.security-page code').wait_for()
                self.assertTrue(page.locator('.security-page img').evaluate('el => el.naturalWidth > 0'))
                import pyotp

                secret = page.locator('.security-page code').inner_text()
                page.fill('#otp', pyotp.TOTP(secret).now())
                page.click('.security-page button[type=submit]')
                page.locator('.recovery-list code').first.wait_for()
                codes = page.locator('.recovery-list code').all_inner_texts()
                self.assertEqual(len(set(codes)), 10)
                with page.expect_download() as downloaded:
                    page.get_by_role('button', name='Скачать .txt').click()
                self.assertTrue(downloaded.value.path().read_text().splitlines() == codes)
                page.get_by_role('button', name='Я сохранил').click()
                page.wait_for_url('**/login')
                page.fill('#username', 'smoketest')
                page.fill('#password', 'Px!7198Snow')
                page.click('button[type=submit]')
                page.locator('.second-factor button').click()
                page.fill('#recovery_code', codes[0])
                page.click('button[type=submit]')
                page.wait_for_url('**/overview')
                page.goto(self.live_server_url + '/security')
                page.get_by_text('Осталось 9 из 10').wait_for()
                page.locator('.security-history').get_by_text('Пароль и резервный код').first.wait_for()
                routes = [
                    '/cloud',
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
                    '/payments',
                    '/balance',
                    '/tariffs',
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
                page.get_by_role('heading', name='SSH workspace').wait_for()
                page.locator('html[lang=en]').wait_for()
                page.click('.test-btn')
                page.get_by_text(
                    'Add the verified host key in connection settings.', exact=False
                ).first.wait_for()
                for route in routes:
                    inspect_layout(route)
                page.set_viewport_size({'width': 390, 'height': 844})
                page.get_by_role('button', name='Open menu').click()
                page.locator('dialog .nav-finance[aria-expanded=false]').click()
                self.assertEqual(page.locator('dialog').get_by_role('link', name='Plans').count(), 1)
                page.locator('dialog').get_by_role('link', name='Monitoring', exact=True).click()
                page.wait_for_url('**/monitoring')
                page.locator('.lang').click()
                page.locator('html[lang=ru]').wait_for()
                page.set_viewport_size({'width': 1366, 'height': 768})
                page.goto(self.live_server_url + '/profile')
                page.locator('.account-grid').wait_for()
                page.keyboard.press('Control+k')
                page.fill('dialog input[type=search]', 'SSH workspace')
                page.keyboard.press('Enter')
                page.locator('.console-input-form').wait_for()
                from .test_ssh import local_ed25519

                page.get_by_role('button', name='Проверить SSH').click()
                page.locator('.diagnosis button').click()
                with local_ed25519(connections=2) as (public, port):
                    for field, value in dict(
                        host='127.0.0.1',
                        port=str(port),
                        username='tester',
                        password='test-only',
                    ).items():
                        page.locator(f'.server-form [name={field}]').fill(value)
                    with page.expect_request('**/api/servers/identity/') as exchange:
                        page.click('.fetch-host-key')
                    self.assertEqual(exchange.value.post_data_json, {'host': '127.0.0.1', 'port': port})
                    page.get_by_text(public.fingerprint, exact=True).wait_for()
                    self.assertFalse(page.locator('.server-form').evaluate('el => el.checkValidity()'))
                    page.locator('.confirm-key input').check()
                    page.click('.server-form button[type=submit]')
                    page.get_by_text('SSH не проверен', exact=True).wait_for()
                    page.click('.test-btn')
                    page.locator('.diagnosis.good').wait_for()
                page.reload()
                page.get_by_text('Последняя проверка SSH успешна', exact=True).wait_for()
                page.get_by_role('button', name='Диагностика', exact=True).click()
                page.get_by_text(public.fingerprint, exact=True).wait_for()
                from concurrent.futures import ThreadPoolExecutor

                from django.db import connections

                from .models import Server, ServerMetric

                def add_reading():
                    try:
                        ServerMetric.objects.create(
                            server=Server.objects.get(name='SSH workspace'),
                            cpu_percent=37.25,
                            memory_percent=41,
                            disk_percent=85,
                        )
                    finally:
                        connections.close_all()

                with ThreadPoolExecutor(max_workers=1) as pool:
                    pool.submit(add_reading).result(timeout=6)
                page.get_by_role('button', name='Мониторинг', exact=True).click()
                with page.expect_download() as exported:
                    page.get_by_role('button', name='CSV').click()
                csv = exported.value.path().read_text()
                self.assertIn('timestamp,cpu_percent,memory_percent,disk_percent', csv)
                self.assertIn(',37.25,41,85,', csv)
                page.set_viewport_size({'width': 390, 'height': 844})
                page.locator('.watch-edit').click()
                page.locator('.watch-form [name=disk]').fill('82')
                self.assertTrue(
                    page.locator('.watch-form').evaluate('el => el.scrollWidth <= el.clientWidth+1')
                )
                if os.getenv('CAPTURE_UI') == '1':
                    page.screenshot(
                        animations='disabled',
                        path=Path(__file__).resolve().parents[2] / 'logs/ui-watch-390.png',
                    )
                page.locator('.watch-form button[type=submit]').click()
                page.locator('.watch-limits').get_by_text('Диск ≥ 82%').wait_for()
                page.reload()
                page.locator('.watch-limits').get_by_text('Диск ≥ 82%').wait_for()
                page.locator('.watch-edit').click()
                page.locator('.watch-stop').click()
                page.locator('.watch-limits').wait_for(state='hidden')
                page.set_viewport_size({'width': 1366, 'height': 768})
                page.goto(self.live_server_url + '/overview')
                page.locator('.load-grid').wait_for()
                self.assertEqual(page.locator('.load-grid a').count(), 3)
                if os.getenv('CAPTURE_UI') == '1':
                    page.screenshot(
                        animations='disabled',
                        path=Path(__file__).resolve().parents[2] / 'logs/ui-load.png',
                    )
                page.locator('.ops-totals a[href*="favorite"]').click()
                page.locator('.resource.server-card').wait_for()
                self.assertEqual(page.locator('.tools select').input_value(), 'favorite')
                page.locator('.profile-menu-toggle:visible').click()
                page.locator('.menu-item-danger').click()
                page.wait_for_url('**/login')
                page.goto(self.live_server_url + '/deposit')
                page.wait_for_url('**/login?next=**')
                page.fill('#username', 'smoketest')
                page.fill('#password', 'Px!7198Snow')
                page.click('button[type=submit]')
                page.locator('.second-factor button').click()
                page.fill('#recovery_code', codes[1])
                page.click('button[type=submit]')
                page.wait_for_url('**/deposit')
                page.wait_for_load_state('networkidle')
                self.assertEqual(errors, [])
            except Exception:
                print(page.url, errors)
                raise
            finally:
                browser.close()

    @override_settings(
        LOCAL_MODE=False,
        CHECKOUT_ORIGIN='https://panel.example.org',
        EMAIL_BACKEND='django.core.mail.backends.locmem.EmailBackend',
        DEFAULT_FROM_EMAIL='verify@example.org',
    )
    def test_email_registration_and_link(self):
        import re

        from django.core import mail
        from django.core.cache import cache
        from playwright.sync_api import sync_playwright

        cache.clear()
        self.addCleanup(cache.clear)
        with sync_playwright() as driver:
            browser = driver.chromium.launch(
                channel=os.getenv('BROWSER_CHANNEL', 'chrome'), headless=True
            )
            try:
                for method in ('code', 'link'):
                    page = browser.new_page(viewport={'width': 390, 'height': 820})
                    page.set_default_timeout(8000)
                    page.route(
                        '**/*',
                        lambda route: (
                            route.continue_()
                            if route.request.url.startswith(self.live_server_url + '/')
                            else route.abort()
                        ),
                    )
                    page.goto(self.live_server_url + '/register?next=/billing')
                    name = f'email-{method}'
                    password = 'Shop!8413_test'
                    for key, value in {
                        'username': name,
                        'email': f'{name}@example.org',
                        'password': password,
                        'password_confirm': password,
                    }.items():
                        page.fill('#' + key, value)
                    page.click('button[type=submit]')
                    page.wait_for_selector('#email-code')
                    self.assertIsNone(page.evaluate("sessionStorage.getItem('access_token')"))
                    body = mail.outbox[-1].body
                    if method == 'code':
                        page.locator('header .lang').click()
                        page.wait_for_selector('html[lang=en] #email-code')
                        page.fill('#email-code', re.search(r'(?m)^([0-9]{6})$', body)[1])
                    else:
                        fragment = re.search(r'/verify-email#\S+', body)[0]
                        page.goto(self.live_server_url + fragment)
                        page.wait_for_selector('.verify-email form')
                        page.wait_for_function('!location.hash')
                        page.locator('header .lang').click()
                        page.wait_for_selector('html[lang=en] .verify-email form')
                        page.wait_for_function('!location.hash')
                    page.click('button[type=submit]')
                    page.locator('.verify-email [role=status]').wait_for()
                    self.assertIsNone(page.evaluate("sessionStorage.getItem('access_token')"))
                    login = page.locator('.verify-email a')
                    self.assertEqual(login.get_attribute('href'), '/login?next=%2Fbilling', method)
                    login.click()
                    page.wait_for_url('**/login?next=%2Fbilling')
                    page.locator('input[autocomplete=current-password]').wait_for()
                    page.fill('#username', name)
                    page.fill('#password', password)
                    with page.expect_response('**/api/auth/token/') as result:
                        page.click('button[type=submit]')
                    self.assertEqual(result.value.status, 200, method)
                    page.wait_for_url('**/billing', wait_until='commit')
                    page.locator('.billing-page').wait_for()
                    page.close()
            finally:
                browser.close()

    def test_checkout(self):
        # Exercise the hosted UI without external traffic, card data or real entitlements.
        from unittest.mock import patch

        from django.contrib.auth import get_user_model

        from .models import CheckoutOrder

        client = get_user_model().objects.create_user(
            username='client', password='TestForShop-692', is_staff=True, email='client@example.org'
        )
        client.profile.email_verified = True
        client.profile.save(update_fields=['email_verified'])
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
            page.wait_for_url('**/overview')
            page.goto(self.live_server_url + '/subscriptions')
            page.locator('.billing-page .plan-list .primary').click()
            page.locator('dialog input[type=checkbox]').check()
            page.locator('dialog button.primary').click()
            page.get_by_text('TEST · Оплачен').wait_for()

            page.goto(self.live_server_url + '/cloud')
            page.locator('.billing-page').wait_for()
            page.wait_for_load_state('networkidle')
            browser.close()
        self.assertEqual(CheckoutOrder.objects.get().state, 'paid')
