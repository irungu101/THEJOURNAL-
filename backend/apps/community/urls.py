from django.urls import path

from .views import (
    CommunityChannelListView,
    CommunityGuidelinesAcceptView,
    CommunityMembersView,
    CommunityMessageDeleteView,
    CommunityMessageListView,
    CommunityModerationView,
    CommunityOwnerInboxView,
    CommunityReactionView,
    CommunityReadView,
    CommunityReportsView,
    CommunityStatsView,
    CommunityStatusView,
    CommunityReportView,
)

app_name = "community"

urlpatterns = [
    path("channels/", CommunityChannelListView.as_view(), name="channel-list"),
    path("channels/<slug:slug>/messages/", CommunityMessageListView.as_view(), name="channel-messages"),
    path("channels/<slug:slug>/read/", CommunityReadView.as_view(), name="channel-read"),
    path("status/", CommunityStatusView.as_view(), name="status"),
    path("guidelines/accept/", CommunityGuidelinesAcceptView.as_view(), name="guidelines-accept"),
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
    path("owner/stats/", CommunityStatsView.as_view(), name="owner-stats"),
]
