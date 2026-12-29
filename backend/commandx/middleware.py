import logging

from django.conf import settings
from django.http import JsonResponse
from django.utils import translation

events = logging.getLogger('commandx.events')


class RequestPolicy:
    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        if not settings.LOCAL_MODE and request.path.startswith(
            (
                '/api/servers/allocated/',
                '/api/servers/create-allocated/',
                '/api/admin/create-allocated-server/',
            )
        ):
            return JsonResponse({'error': 'Локальные пространства отключены'}, status=403)
        language = 'en' if request.headers.get('Accept-Language', '').lower().startswith('en') else 'ru'
        with translation.override(language):
            response = self.get_response(request)
        if request.path.startswith('/api/'):
            response['Cache-Control'] = 'no-store'
            if request.method != 'GET' or response.status_code >= 400:
                endpoint = getattr(request.resolver_match, 'url_name', None)
                events.info(
                    'user=%s method=%s endpoint=%s status=%s',
                    getattr(request.user, 'pk', None),
                    request.method,
                    endpoint,
                    response.status_code,
                )
        elif request.path.startswith('/assets/') and response.status_code == 200:
            response['Cache-Control'] = 'public, max-age=31536000, immutable'
        if not request.path.startswith('/django-admin/'):
            response['Content-Security-Policy'] = (
                "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'"
            )
        response['Permissions-Policy'] = 'camera=(), microphone=(), geolocation=()'
        return response
