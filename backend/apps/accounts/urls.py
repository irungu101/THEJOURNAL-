from django.urls import path

from .views import (
    ChangePasswordView,
    CurrentUserView,
    CsrfTokenView,
    GoogleOAuthCallbackView,
    GoogleOAuthStartView,
    LoginView,
    LogoutView,
    PossibleSharingView,
    RegistrationView,
    ChooseUsernameView,
    UsernameAvailabilityView,
    PublicationManagerListCreateView,
    PublicationManagerDetailView,
    OwnershipTransferView,
    OwnershipRecoveryView,
    OwnerInvitationView,
    OwnerInvitationRedemptionView,
    ManagerInvitationRedemptionView,
    PasswordResetRequestView,
    PasswordResetConfirmView,
)

app_name = "accounts"

urlpatterns = [
    path("csrf/", CsrfTokenView.as_view(), name="csrf"),
    path("register/", RegistrationView.as_view(), name="register"),
    path("username-available/", UsernameAvailabilityView.as_view(), name="username-available"),
    path("username/", ChooseUsernameView.as_view(), name="choose-username"),
    path("login/", LoginView.as_view(), name="login"),
    path("google/start/", GoogleOAuthStartView.as_view(), name="google-oauth-start"),
    path("google/callback/", GoogleOAuthCallbackView.as_view(), name="google-oauth-callback"),
    path("logout/", LogoutView.as_view(), name="logout"),
    path("me/", CurrentUserView.as_view(), name="me"),
    path("password/change/", ChangePasswordView.as_view(), name="password-change"),
    path("possible-sharing/", PossibleSharingView.as_view(), name="possible-sharing"),
    path("managers/", PublicationManagerListCreateView.as_view(), name="publication-manager-list-create"),
    path("managers/<int:pk>/", PublicationManagerDetailView.as_view(), name="publication-manager-detail"),
    path("managers/<int:pk>/transfer-ownership/", OwnershipTransferView.as_view(), name="ownership-transfer"),
    path("managers/<int:pk>/recover-ownership/", OwnershipRecoveryView.as_view(), name="ownership-recovery"),
    path("owner-invitations/", OwnerInvitationView.as_view(), name="owner-invitation"),
    path("owner-invitations/redeem/", OwnerInvitationRedemptionView.as_view(), name="owner-invitation-redeem"),
    path("manager-invitations/redeem/", ManagerInvitationRedemptionView.as_view(), name="manager-invitation-redeem"),
    path("password-reset/", PasswordResetRequestView.as_view(), name="password-reset-request"),
    path("password-reset/confirm/", PasswordResetConfirmView.as_view(), name="password-reset-confirm"),
]
