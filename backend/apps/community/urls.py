from django.urls import path

from .extended_views import (
    CommunityAuditLogView,
    CommunityChannelManageView,
    CommunityInboxResolveView,
    CommunityInboxUnreadView,
    CommunityMemberSearchView,
    CommunitySettingsView,
)
from .views import (
    CommunityChannelListView,
    CommunityMembersView,
    CommunityMessageDeleteView,
    CommunityMessageListView,
    CommunityModerationView,
    CommunityOwnerInboxView,
    CommunityReactionView,
    CommunityReadView,
    CommunityReportsView,
    CommunityStatusView,
    CommunityReportView,
)

app_name = "community"

urlpatterns = [
    path("channels/", CommunityChannelListView.as_view(), name="channel-list"),
    path("channels/<slug:slug>/messages/", CommunityMessageListView.as_view(), name="channel-messages"),
    path("channels/<slug:slug>/read/", CommunityReadView.as_view(), name="channel-read"),
    path("status/", CommunityStatusView.as_view(), name="status"),
    path("messages/<int:message_id>/delete/", CommunityMessageDeleteView.as_view(), name="message-delete"),
    path("messages/<int:message_id>/reactions/", CommunityReactionView.as_view(), name="message-reaction"),
    path("messages/<int:message_id>/report/", CommunityReportView.as_view(), name="message-report"),
    path("moderate/<str:action>/", CommunityModerationView.as_view(), name="moderate-no-target"),
    path("moderate/<str:action>/<int:message_id>/", CommunityModerationView.as_view(), name="moderate-message"),
    path("moderate/<str:action>/user/<int:user_id>/", CommunityModerationView.as_view(), name="moderate-user"),
    path("owner/inbox/", CommunityOwnerInboxView.as_view(), name="owner-inbox"),
    path("owner/reports/", CommunityReportsView.as_view(), name="owner-reports"),
    path("owner/reports/<int:report_id>/", CommunityReportsView.as_view(), name="owner-report-detail"),
    path("owner/members/", CommunityMembersView.as_view(), name="owner-members"),
    path("settings/", CommunitySettingsView.as_view(), name="settings"),
    path("members/search/", CommunityMemberSearchView.as_view(), name="member-search"),
    path("owner/channels/", CommunityChannelManageView.as_view(), name="channel-manage"),
    path("owner/channels/<int:channel_id>/", CommunityChannelManageView.as_view(), name="channel-manage-detail"),
    path("owner/audit/", CommunityAuditLogView.as_view(), name="owner-audit"),
    path("owner/inbox/<slug:slug>/resolve/", CommunityInboxResolveView.as_view(), name="inbox-resolve"),
    path("owner/inbox/<slug:slug>/unread/", CommunityInboxUnreadView.as_view(), name="inbox-unread"),
]
