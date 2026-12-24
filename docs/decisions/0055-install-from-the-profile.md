# 0055: The app can be installed from the profile

Date: 24 December 2026

- A member removed the app from the phone, and Chrome's menu then said "This app cannot be installed", with a grey C in place of the logo.
  The manifest and the icon were fine. Chrome loads both once per page and remembers a failure for as long as that page is open; its menu also
  gives up after 8 seconds (`InstallablePageData`, `kDataTimeoutInMilliseconds`). One lost request on a weak line is enough.
- On an Android phone the page now asks for another check 10 and 45 seconds after loading and when the line comes back: the link to the manifest is
  taken out and put back, which makes Chrome forget its answer. That helps its menu as well as our button.
- Profile has "Install app". When Chrome has finished its check it opens Chrome's own question at once, without the 8 seconds.
  Else a tap asks for a new check. It is not shown inside the installed app or in a browser that cannot install.
- The icon of the page and the icon of the app are one file, so the app's icon is mostly there before Chrome asks for it.
- To test this, use the full Chromium (`channel: 'chromium'`): the headless shell calls every page installable without looking.
- A picture named in a manifest stays on the server when the manifest changes: a page that is still open asks for the old name.
