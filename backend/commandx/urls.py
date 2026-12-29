"""
URL configuration for commandx project.
"""

from api.security import LoginSerializer, RefreshSerializer, SecurityView
from django.conf import settings
from django.urls import include, path
from rest_framework.permissions import AllowAny
from rest_framework_simplejwt.views import TokenBlacklistView, TokenObtainPairView, TokenRefreshView


# Создаем кастомные view с явным указанием AllowAny для обхода глобальных настроек
class PublicTokenObtainPairView(TokenObtainPairView):
    serializer_class = LoginSerializer
    throttle_scope = 'login'
    permission_classes = [AllowAny]


class PublicTokenRefreshView(TokenRefreshView):
    serializer_class = RefreshSerializer
    throttle_scope = 'login'
    permission_classes = [AllowAny]


urlpatterns = [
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
