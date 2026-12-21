package ai.linedesk.prototype.ui

import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.WindowInsetsSides
import androidx.compose.foundation.layout.only
import androidx.compose.runtime.Composable

@Composable
fun topInsets(): WindowInsets = appInsets().only(WindowInsetsSides.Top + WindowInsetsSides.Horizontal)

@Composable
fun bottomInsets(): WindowInsets = appInsets().only(WindowInsetsSides.Bottom + WindowInsetsSides.Horizontal)
