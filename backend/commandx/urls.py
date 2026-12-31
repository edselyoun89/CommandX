"""
URL configuration for commandx project.
"""

from api.security import LoginSerializer, RefreshSerializer, SecurityView
from api.verification import begin_verification
from django.conf import settings
from django.db import DatabaseError, connection
from django.http import JsonResponse
from django.urls import include, path
from django.views.decorators.http import require_GET
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework_simplejwt.views import TokenBlacklistView, TokenObtainPairView, TokenRefreshView


# Создаем кастомные view с явным указанием AllowAny для обхода глобальных настроек
class PublicTokenObtainPairView(TokenObtainPairView):
    serializer_class = LoginSerializer
    throttle_scope = 'login'
    permission_classes = [AllowAny]

    def post(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        if serializer.validated_data.get('verification_required'):
            response = begin_verification(request, user=serializer.user)
            if response.status_code >= 400 and request.data.get('recovery_code'):
                response.data['recovery_consumed'] = True
            return response
        return Response(serializer.validated_data)


class PublicTokenRefreshView(TokenRefreshView):
    serializer_class = RefreshSerializer
    throttle_scope = 'login'
    permission_classes = [AllowAny]


@require_GET
def ready(request):
    try:
        with connection.cursor() as cursor:
            cursor.execute('SELECT 1')
            cursor.fetchone()
    except DatabaseError:
        return JsonResponse({'ready': False}, status=503)
    return JsonResponse({'ready': True, 'host_keys': True})


urlpatterns = [
    path('api/ready/', ready, name='ready'),
    path('api/auth/logout/', TokenBlacklistView.as_view(), name='logout'),
    path('api/auth/security/', SecurityView.as_view(), name='security'),
    path('api/auth/token/', PublicTokenObtainPairView.as_view(), name='token_obtain_pair'),
    path('api/auth/token/refresh/', PublicTokenRefreshView.as_view(), name='token_refresh'),
    path('api/', include('api.urls')),
]

# Serve media files in development
if settings.DEBUG or settings.LOCAL_MODE:
    from django.urls import re_path
    from django.views.static import serve

    urlpatterns += [
        re_path(
            r'^media/avatars/(?P<path>[a-f0-9]{32}\.png)$',
            serve,
            {'document_root': settings.MEDIA_ROOT / 'avatars'},
        )
    ]

    from django.http import FileResponse

    dist = settings.PROJECT_ROOT / "frontend" / "dist"

    def app(request):
        return FileResponse((dist / "index.html").open("rb"), content_type="text/html; charset=utf-8")

    urlpatterns += [
        re_path(r'^assets/(?P<path>.+)$', serve, {'document_root': dist / 'assets'}),
        re_path(r'^(?!api/|media/|django-admin/).*$', app),
    ]
