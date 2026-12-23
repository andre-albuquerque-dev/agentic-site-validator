---
name: wordpress-signals
description: WordPress specifics observed passively in the page and its requests - version disclosure in the generator tag and ver= query strings, the weight of each plugin and theme by its wp-content path, jQuery Migrate, REST API discovery, admin-ajax calls, and the LiteSpeed page cache header. Use when reconnaissance detects WordPress and the page's weight, requests or disclosures need explaining.
license: Proprietary (see LICENSE)
metadata:
  author: agentic-site-validator
  version: "1.0"
---

# WordPress signals

Observe only what the page loads by itself. Never request `wp-login.php`, `xmlrpc.php`, `/wp-json/` routes, `readme.html` or any other WordPress endpoint, and never guess plugin paths: that is a security scan, which this tool does not do.

## Version disclosure

`<meta name="generator" content="WordPress X.Y">` and `?ver=X.Y` on core scripts and styles name the version, since WordPress appends its own version to every asset enqueued without one. Rate it as `security-headers` rates a version in a disclosure header, `minor`, in one finding for the tag and every `?ver=`. Recommend keeping WordPress updated, which matters more than hiding the number.

## Weight by plugin and theme

- Group requests by `/wp-content/plugins/<slug>/` and `/wp-content/themes/<slug>/`, with count, bytes and render-blocking resources per slug. This names the plugin behind the weight, which a site owner can replace, configure or remove.
- A plugin whose files load on a page that does not use its feature, such as a form plugin on a page without a form: `review`, since the slug suggests the feature but does not prove it.

## Core scripts

WordPress loads jQuery Migrate with jQuery by default (`/wp-includes/js/jquery/jquery-migrate.min.js`), to keep old plugin code working: `info`. `framework-runtime-errors` explains its console messages.

## REST API and admin-ajax

- A `Link` header or `<link>` element with `rel="https://api.w.org/"` announces the REST API. It is normal, never a finding, and never followed.
- Requests to `/wp-admin/admin-ajax.php` run WordPress on the server for each call: report their time and status like any API call (`network-triage`). The network guard aborts those sent with `POST` after the load, like every request that could change data: blocked by the safety policy, never a failure.

## Page cache

`x-litespeed-cache: hit` or `miss` comes from the LiteSpeed page cache. A `miss` on both loads means PHP renders the page on every visit, which LiteSpeed's own documentation calls a sign that something is wrong: `info`, with the time to first byte. CDN cache headers are in `http-delivery`.

## References

- WordPress developer reference: [`wp_generator()`](https://developer.wordpress.org/reference/functions/wp_generator/), [`wp_enqueue_script()`](https://developer.wordpress.org/reference/functions/wp_enqueue_script/) and [REST API discovery](https://developer.wordpress.org/rest-api/using-the-rest-api/discovery/).
- LiteSpeed: [LSCache for WordPress troubleshooting](https://docs.litespeedtech.com/lscache/lscwp/troubleshoot/).
