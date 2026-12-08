<?php
/**
 * Plugin Name: Kaze Auth
 * Description: Registration, account and product-review endpoints for the Kaze storefront. Creates WordPress customers and returns a JWT so a new account is signed in immediately.
 * Version: 1.0.0
 * Author: Kaze
 *
 * Lives in wp-content/mu-plugins so it loads automatically and cannot be
 * deactivated by accident. Keep it in sync with the copy in the storefront repo
 * at wordpress/mu-plugins/kaze-auth.php.
 *
 * @package Kaze
 */

defined( 'ABSPATH' ) || exit;

/**
 * Registers the /kaze/v1/register route.
 */
add_action(
	'rest_api_init',
	function () {
		register_rest_route(
			'kaze/v1',
			'/register',
			array(
				'methods'             => 'POST',
				'callback'            => 'kaze_register_customer',
				'permission_callback' => '__return_true',
				'args'                => array(
					'email'      => array(
						'required'          => true,
						'type'              => 'string',
						'format'            => 'email',
						'sanitize_callback' => 'sanitize_email',
					),
					'password'   => array(
						'required' => true,
						'type'     => 'string',
					),
					'first_name' => array(
						'required'          => false,
						'type'              => 'string',
						'sanitize_callback' => 'sanitize_text_field',
					),
					'last_name'  => array(
						'required'          => false,
						'type'              => 'string',
						'sanitize_callback' => 'sanitize_text_field',
					),
				),
			)
		);
	}
);

/**
 * Creates a customer account and returns a JWT for it.
 *
 * @param WP_REST_Request $request Incoming request.
 * @return WP_REST_Response|WP_Error
 */
function kaze_register_customer( WP_REST_Request $request ) {
	$email      = (string) $request->get_param( 'email' );
	$password   = (string) $request->get_param( 'password' );
	$first_name = (string) $request->get_param( 'first_name' );
	$last_name  = (string) $request->get_param( 'last_name' );

	if ( ! is_email( $email ) ) {
		return new WP_Error( 'kaze_invalid_email', 'Enter a valid email address.', array( 'status' => 400 ) );
	}

	// Keep the rule the same as WooCommerce: 8 characters minimum.
	if ( strlen( $password ) < 8 ) {
		return new WP_Error(
			'kaze_weak_password',
			'Use a password of at least 8 characters.',
			array( 'status' => 400 )
		);
	}

	if ( email_exists( $email ) ) {
		return new WP_Error(
			'kaze_email_exists',
			'An account already exists for this email. Log in instead.',
			array( 'status' => 409 )
		);
	}

	// Derive a unique username from the email local part.
	$base     = sanitize_user( current( explode( '@', $email ) ), true );
	$base     = $base ? $base : 'customer';
	$username = $base;
	$suffix   = 1;
	while ( username_exists( $username ) ) {
		++$suffix;
		$username = $base . $suffix;
	}

	$user_id = wp_insert_user(
		array(
			'user_login'   => $username,
			'user_email'   => $email,
			'user_pass'    => $password,
			'first_name'   => $first_name,
			'last_name'    => $last_name,
			'display_name' => trim( $first_name . ' ' . $last_name ) ?: $username,
			'role'         => 'customer',
		)
	);

	if ( is_wp_error( $user_id ) ) {
		return new WP_Error(
			'kaze_register_failed',
			$user_id->get_error_message(),
			array( 'status' => 500 )
		);
	}

	// WooCommerce keeps billing/shipping names on the customer record.
	if ( function_exists( 'wc_create_new_customer' ) ) {
		update_user_meta( $user_id, 'billing_first_name', $first_name );
		update_user_meta( $user_id, 'billing_last_name', $last_name );
		update_user_meta( $user_id, 'billing_email', $email );
		update_user_meta( $user_id, 'shipping_first_name', $first_name );
		update_user_meta( $user_id, 'shipping_last_name', $last_name );
	}

	$user = get_user_by( 'id', $user_id );

	$response = array(
		'success' => true,
		'message' => 'Account created.',
		'data'    => array(
			'id'          => $user_id,
			'username'    => $user->user_login,
			'email'       => $email,
			'firstName'   => $first_name,
			'lastName'    => $last_name,
			'displayName' => $user->display_name,
		),
	);

	// Sign the new customer in straight away so checkout can continue.
	// JWT Auth's Auth::generate_token( WP_User, false ) returns the full response
	// envelope as an array: { success, statusCode, code, message, data: { token } }.
	if ( class_exists( '\JWTAuth\Auth' ) ) {
		$jwt_auth = new \JWTAuth\Auth();
		$token_result = $jwt_auth->generate_token( $user, false );

		if ( is_array( $token_result ) && ! empty( $token_result['data']['token'] ) ) {
			$response['token'] = $token_result['data']['token'];
		} elseif ( $token_result instanceof WP_REST_Response ) {
			$token_data = $token_result->get_data();
			if ( is_array( $token_data ) && ! empty( $token_data['data']['token'] ) ) {
				$response['token'] = $token_data['data']['token'];
			}
		} elseif ( is_string( $token_result ) && $token_result ) {
			$response['token'] = $token_result;
		}
	}

	return new WP_REST_Response( $response, 201 );
}

/**
 * Exposes the Store API session headers to the browser.
 *
 * The headless checkout needs two things cross-origin:
 *
 *  - `Nonce`, which the Store API requires on cart and checkout requests.
 *  - `Cart-Token`, which keeps the server side cart across requests.
 *
 * WordPress only exposes a small allowlist of response headers to JavaScript,
 * and WooCommerce adds `Cart-Token` but not `Nonce`. Without `Nonce` in this
 * list the browser silently drops it, every cart call is rejected, and the
 * checkout fails with a misleading "cannot reach the store" error.
 */
add_filter(
	'rest_exposed_cors_headers',
	function ( $headers ) {
		$headers[] = 'Nonce';
		$headers[] = 'Nonce-Timestamp';
		return $headers;
	}
);

/**
 * Trusts the local storefront as a CORS origin.
 *
 * WooCommerce's Store API replaces WordPress's CORS handler with its own, and
 * only sends `Access-Control-Allow-Origin` when the request carries a valid
 * cart token *or* the origin is on the allowed list. The very first cart call
 * has no token yet, so without this the browser blocks the response and the
 * whole checkout fails before it starts.
 *
 * Only the development storefront origins are added, so this does not open the
 * API to arbitrary sites. Filter `kaze_allowed_origins` to change the list.
 */
add_filter(
	'allowed_http_origins',
	function ( $origins ) {
		$extra = apply_filters(
			'kaze_allowed_origins',
			array(
				'http://localhost:4321',
				'http://127.0.0.1:4321',
				'http://localhost:4322',
				'http://127.0.0.1:4322',
			)
		);

		return array_values( array_unique( array_merge( $origins, $extra ) ) );
	}
);

/**
 * Extends the JWT lifetime so a signed in customer stays signed in.
 *
 * The JWT Auth plugin hardcodes ten minutes (`class-auth.php`, `generate_token`).
 * That is fine for an API that is called in bursts, but on a storefront it means
 * a shopper who spends twenty minutes browsing is silently signed out and bounced
 * to the login page mid checkout.
 *
 * Thirty days matches the refresh token lifetime the plugin already uses, so the
 * access token and the refresh cookie expire together rather than leaving a
 * refresh token that can never be redeemed. The token still expires: this is a
 * longer session, not an immortal one. Signing out clears it from the browser,
 * and deleting cookies and site data clears it too.
 *
 * Filter `kaze_jwt_lifetime` to change it. Keep it in step with the cookie notice
 * copy in `src/components/site/CookieNotice.tsx`.
 */
add_filter(
	'jwt_auth_expire',
	function ( $expire, $issued_at ) {
		$lifetime = (int) apply_filters( 'kaze_jwt_lifetime', 30 * DAY_IN_SECONDS );
		return $issued_at + $lifetime;
	},
	10,
	2
);

/**
 * Registers `/kaze/v1/session`, which trades a valid token for a fresh one.
 *
 * A long lived token alone would still expire while a tab sits open, and a
 * shopper who leaves the site open for a month would be signed out without
 * warning. This route lets the storefront slide the expiry forward while the
 * customer is active, so the practical session lasts as long as they keep using
 * the site, and ends thirty days after they stop.
 *
 * It is deliberately narrow: it only reissues a token for the user that the
 * presented token already proves, so it cannot be used to escalate to another
 * account. No password is accepted or checked here.
 */
add_action(
	'rest_api_init',
	function () {
		register_rest_route(
			'kaze/v1',
			'/session',
			array(
				'methods'             => 'POST',
				'callback'            => 'kaze_refresh_session',
				'permission_callback' => '__return_true',
			)
		);
	}
);

/**
 * Reissues a JWT for the currently authenticated user.
 *
 * Returns 401 when the token is missing, expired or invalid, so the storefront
 * can tell "sign in again" apart from "the store is broken".
 */
function kaze_refresh_session() {
	if ( ! is_user_logged_in() ) {
		return new WP_Error(
			'kaze_not_signed_in',
			'Your session has ended. Sign in again to continue.',
			array( 'status' => 401 )
		);
	}

	$user = wp_get_current_user();

	if ( ! class_exists( '\JWTAuth\Auth' ) ) {
		return new WP_Error(
			'kaze_jwt_missing',
			'The authentication plugin is not active.',
			array( 'status' => 500 )
		);
	}

	$jwt_auth     = new \JWTAuth\Auth();
	$token_result = $jwt_auth->generate_token( $user, false );

	$token = '';
	if ( is_array( $token_result ) && ! empty( $token_result['data']['token'] ) ) {
		$token = $token_result['data']['token'];
	} elseif ( $token_result instanceof WP_REST_Response ) {
		$data = $token_result->get_data();
		if ( is_array( $data ) && ! empty( $data['data']['token'] ) ) {
			$token = $data['data']['token'];
		}
	}

	if ( ! $token ) {
		return new WP_Error(
			'kaze_token_failed',
			'Could not extend your session. Sign in again to continue.',
			array( 'status' => 500 )
		);
	}

	$payload = kaze_user_payload( $user );

	return array(
		'success' => true,
		'token'   => $token,
		'user'    => $payload['user'],
	);
}

/**
 * Tells the storefront which payment methods are usable.
 *
 * The checkout UI reads this so it never offers a gateway WooCommerce has
 * disabled, which would fail server side at the very end of the flow.
 */
add_action(
	'rest_api_init',
	function () {
		register_rest_route(
			'kaze/v1',
			'/payment-methods',
			array(
				'methods'             => 'GET',
				'callback'            => 'kaze_payment_methods',
				'permission_callback' => '__return_true',
			)
		);
	}
);

/**
 * Returns the enabled WooCommerce payment gateways.
 *
 * @return WP_REST_Response
 */
function kaze_payment_methods() {
	$methods = array();

	if ( function_exists( 'WC' ) && WC()->payment_gateways() ) {
		foreach ( WC()->payment_gateways()->get_available_payment_gateways() as $gateway ) {
			$methods[] = array(
				'id'          => $gateway->id,
				'title'       => wp_strip_all_tags( $gateway->get_title() ),
				'description' => wp_strip_all_tags( $gateway->get_description() ),
			);
		}
	}

	return new WP_REST_Response( array( 'methods' => $methods ), 200 );
}

/**
 * Publishes WooCommerce's store notice for the announcement bar.
 *
 * The storefront is a static build, so WooCommerce's own `woocommerce_demo_store`
 * banner never renders: it is hooked to `wp_body_open`, which only fires inside
 * the active WordPress theme, and no visitor loads that theme. This route
 * exposes the same option so the Astro bar can show it instead, which means the
 * message is editable in Appearance > Customize > WooCommerce > Store Notice
 * rather than in `src/config.ts`.
 *
 * Two deliberate choices:
 *
 *  - The text is returned as **plain text**. WooCommerce sanitises the option
 *    with `wp_kses_post`, so it may contain markup, but the bar renders a string.
 *    Stripping here keeps the frontend free of `set:html` and the injection
 *    surface that comes with it.
 *  - `enabled` reflects WooCommerce's own toggle, so turning the notice off in
 *    wp-admin hides the bar. The storefront falls back to its built-in copy when
 *    this route is unreachable, so a WordPress outage does not blank the bar.
 *
 * The notice is public information, so no authentication is required.
 */
add_action(
	'rest_api_init',
	function () {
		register_rest_route(
			'kaze/v1',
			'/store-notice',
			array(
				'methods'             => 'GET',
				'callback'            => 'kaze_store_notice',
				'permission_callback' => '__return_true',
			)
		);
	}
);

/**
 * Returns the configured store notice.
 *
 * `endsAt` is the real deadline for the promotion, or `null` when there is not
 * one. The bar used to show a countdown that always ticked to midnight, which is
 * invented urgency: it reset every night and the advertised coupon had no expiry
 * at all. Rather than delete the countdown, it is now driven by the coupon the
 * notice actually mentions, so it appears only when the code really does expire.
 *
 * @return WP_REST_Response
 */
function kaze_store_notice() {
	$enabled = 'no' !== get_option( 'woocommerce_demo_store', 'no' );
	$raw     = (string) get_option( 'woocommerce_demo_store_notice', '' );

	// `wp_strip_all_tags` then decode, so an ampersand escaped by the editor
	// (`&amp;`) reaches the browser as the character the author typed.
	$text = trim( html_entity_decode( wp_strip_all_tags( $raw ), ENT_QUOTES, 'UTF-8' ) );

	return new WP_REST_Response(
		array(
			'enabled' => $enabled && '' !== $text,
			'text'    => $text,
			'ends_at' => kaze_notice_deadline( $text ),
		),
		200
	);
}

/**
 * Finds the soonest expiry among the coupons the notice mentions.
 *
 * Only codes that genuinely exist in WooCommerce count, and only when they
 * expire in the future, so a countdown cannot be attached to an invented code or
 * an already expired one. Matching is whole word and case insensitive, because
 * the notice is prose: `STILL10` must match, but the letters inside another word
 * must not.
 *
 * @param string $text The notice text.
 * @return string|null ISO 8601 date, or null when nothing expires.
 */
function kaze_notice_deadline( $text ) {
	if ( '' === $text || ! function_exists( 'wc_get_coupon_id_by_code' ) ) {
		return null;
	}

	// Every coupon code in the store. Small by nature, and this runs once per
	// notice fetch rather than per product.
	$codes = get_posts(
		array(
			'post_type'      => 'shop_coupon',
			'post_status'    => 'publish',
			'numberposts'    => -1,
			'fields'         => 'ids',
		)
	);

	$soonest = null;
	foreach ( $codes as $coupon_id ) {
		$coupon = new WC_Coupon( $coupon_id );
		$code   = $coupon->get_code();
		if ( ! $code ) {
			continue;
		}

		if ( ! preg_match( '/(?<![A-Za-z0-9])' . preg_quote( $code, '/' ) . '(?![A-Za-z0-9])/i', $text ) ) {
			continue;
		}

		$expires = $coupon->get_date_expires();
		if ( ! $expires ) {
			continue;
		}

		$timestamp = $expires->getTimestamp();
		if ( $timestamp <= time() ) {
			continue;
		}

		if ( null === $soonest || $timestamp < $soonest ) {
			$soonest = $timestamp;
		}
	}

	return null === $soonest ? null : gmdate( 'c', $soonest );
}

/**
 * Publishes the countries and states WooCommerce will validate addresses against.
 *
 * The checkout form needs these for two reasons:
 *
 *  1. The Store API rejects an address whose postcode does not match the
 *     country's format, or whose state is not a subdivision of that country.
 *     Guessing a country (as the form used to, always sending "US") means any
 *     non-US customer cannot complete an order.
 *  2. Some countries have no states at all, so the form must not demand one.
 *
 * The list is public information, so no authentication is required.
 */
add_action(
	'rest_api_init',
	function () {
		register_rest_route(
			'kaze/v1',
			'/countries',
			array(
				'methods'             => 'GET',
				'callback'            => 'kaze_countries',
				'permission_callback' => '__return_true',
			)
		);
	}
);

/**
 * Returns every country, its states, and the store's default country.
 *
 * @return WP_REST_Response
 */
function kaze_countries() {
	if ( ! function_exists( 'WC' ) || ! WC()->countries ) {
		return new WP_REST_Response( array( 'countries' => array() ), 200 );
	}

	$wc_countries = WC()->countries->get_countries();
	$wc_states    = WC()->countries->get_states();

	$countries = array();
	foreach ( $wc_countries as $code => $name ) {
		$states = array();
		if ( ! empty( $wc_states[ $code ] ) ) {
			foreach ( $wc_states[ $code ] as $state_code => $state_name ) {
				$states[] = array(
					'code' => (string) $state_code,
					'name' => html_entity_decode( wp_strip_all_tags( $state_name ), ENT_QUOTES, 'UTF-8' ),
				);
			}
		}

		$countries[] = array(
			'code'   => (string) $code,
			'name'   => html_entity_decode( wp_strip_all_tags( $name ), ENT_QUOTES, 'UTF-8' ),
			'states' => $states,
		);
	}

	// woocommerce_default_country is stored as "US:NY" when a default state exists.
	$default         = (string) get_option( 'woocommerce_default_country', '' );
	$default_parts   = explode( ':', $default );
	$default_country = $default_parts[0] ? $default_parts[0] : '';
	$default_state   = isset( $default_parts[1] ) ? $default_parts[1] : '';

	return new WP_REST_Response(
		array(
			'countries'       => $countries,
			'default_country' => $default_country,
			'default_state'   => $default_state,
		),
		200
	);
}

/**
 * Account routes: order history and editable profile.
 *
 * Both require an authenticated customer. JWT Auth sets `current_user_id` for
 * REST requests from the Bearer token, so `is_user_logged_in()` is enough and
 * no admin credentials are involved. Only data belonging to that user is read
 * or written.
 */
add_action(
	'rest_api_init',
	function () {
		register_rest_route(
			'kaze/v1',
			'/account/orders',
			array(
				'methods'             => 'GET',
				'callback'            => 'kaze_account_orders',
				'permission_callback' => 'kaze_is_customer',
			)
		);

		register_rest_route(
			'kaze/v1',
			'/account',
			array(
				'methods'             => 'GET',
				'callback'            => 'kaze_account_profile',
				'permission_callback' => 'kaze_is_customer',
			)
		);

		register_rest_route(
			'kaze/v1',
			'/account',
			array(
				'methods'             => 'PUT',
				'callback'            => 'kaze_account_update',
				'permission_callback' => 'kaze_is_customer',
				'args'                => array(
					'first_name' => array( 'type' => 'string', 'sanitize_callback' => 'sanitize_text_field' ),
					'last_name'  => array( 'type' => 'string', 'sanitize_callback' => 'sanitize_text_field' ),
					'email'      => array( 'type' => 'string', 'sanitize_callback' => 'sanitize_email' ),
					'password'   => array( 'type' => 'string' ),
				),
			)
		);
	}
);

/**
 * Requires a signed in customer.
 *
 * @return bool|WP_Error
 */
function kaze_is_customer() {
	if ( ! is_user_logged_in() ) {
		return new WP_Error(
			'kaze_login_required',
			'Please log in to view your account.',
			array( 'status' => 401 )
		);
	}

	return true;
}

/**
 * The order stages shown in the account UI, in progression order.
 *
 * Kept on the server so the labels a customer sees match the WooCommerce
 * statuses the store actually uses. A bank-transfer order starts on hold while
 * payment clears, then moves to processing when it is paid and being prepared,
 * and finally to completed once received. This follows WooCommerce's own
 * lifecycle order rather than a custom one.
 *
 * @return array<int, array{status: string, label: string}>
 */
function kaze_order_stages() {
	return array(
		array( 'status' => 'pending', 'label' => 'Pending payment' ),
		array( 'status' => 'on-hold', 'label' => 'On hold' ),
		array( 'status' => 'processing', 'label' => 'Processing' ),
		array( 'status' => 'completed', 'label' => 'Completed' ),
	);
}

/**
 * Human readable labels for every WooCommerce order status.
 *
 * @return array<string, string>
 */
function kaze_order_status_labels() {
	$labels = array();
	foreach ( kaze_order_stages() as $stage ) {
		$labels[ $stage['status'] ] = $stage['label'];
	}

	return array_merge(
		$labels,
		array(
			'cancelled' => 'Cancelled',
			'refunded'  => 'Refunded',
			'failed'    => 'Payment failed',
			'trash'     => 'Cancelled',
		)
	);
}

/**
 * Formats one of an order's addresses into display lines.
 *
 * Uses WooCommerce's own `get_formatted_address()`, so the account page shows the
 * address exactly as the customer's confirmation email does. Building the lines
 * by hand would drift: address layouts are per country, and a US address puts the
 * state and postcode on one line while a UK one does not.
 *
 * State and country are expanded to their full names, because `NY` and `US` mean
 * nothing to a customer reading their own order back.
 *
 * @param WC_Order $order Order record.
 * @param string   $type  Either `billing` or `shipping`.
 * @return array{lines: string[], fields: array<string, string>}
 */
function kaze_order_address( $order, $type = 'billing' ) {
	$get = static function ( $key ) use ( $order, $type ) {
		return (string) $order->{'get_' . $type . '_' . $key}();
	};

	$country = $get( 'country' );
	$state   = $get( 'state' );

	$countries = function_exists( 'WC' ) && WC()->countries ? WC()->countries : null;
	$state_name = $state;
	if ( $countries && $country && $state ) {
		$states = $countries->get_states( $country );
		if ( is_array( $states ) && isset( $states[ $state ] ) ) {
			$state_name = (string) $states[ $state ];
		}
	}
	$country_name = $country;
	if ( $countries && $country && isset( $countries->countries[ $country ] ) ) {
		$country_name = (string) $countries->countries[ $country ];
	}

	$lines = array();
	if ( $countries ) {
		$html = $countries->get_formatted_address(
			array(
				'first_name' => $get( 'first_name' ),
				'last_name'  => $get( 'last_name' ),
				'company'    => $get( 'company' ),
				'address_1'  => $get( 'address_1' ),
				'address_2'  => $get( 'address_2' ),
				'city'       => $get( 'city' ),
				'state'      => $state,
				'postcode'   => $get( 'postcode' ),
				'country'    => $country,
			)
		);

		// WooCommerce returns HTML with `<br/>` between lines and escapes each
		// part, so split first and then decode, or the entities survive.
		foreach ( preg_split( '/<br\s*\/?>/i', (string) $html ) as $part ) {
			$text = trim( html_entity_decode( wp_strip_all_tags( $part ), ENT_QUOTES, 'UTF-8' ) );
			if ( '' !== $text ) {
				$lines[] = $text;
			}
		}
	}

	return array(
		'lines'  => $lines,
		'fields' => array(
			'first_name'   => $get( 'first_name' ),
			'last_name'    => $get( 'last_name' ),
			'company'      => $get( 'company' ),
			'address_1'    => $get( 'address_1' ),
			'address_2'    => $get( 'address_2' ),
			'city'         => $get( 'city' ),
			'state'        => $state,
			'state_name'   => $state_name,
			'postcode'     => $get( 'postcode' ),
			'country'      => $country,
			'country_name' => $country_name,
			'email'        => 'billing' === $type ? $get( 'email' ) : '',
			'phone'        => 'billing' === $type ? $get( 'phone' ) : '',
		),
	);
}

/**
 * Lists the signed in customer's orders, newest first.
 *
 * `customer_id` is used rather than billing email so orders stay linked even
 * if the customer later changes their email address.
 *
 * Each order carries everything the account page needs to answer "what did I
 * order, where is it going, and how did I pay": both addresses, the payment
 * method, the price breakdown, the coupon codes, and the key dates. All of it is
 * read from the order, never recalculated, so the account page cannot disagree
 * with the invoice WooCommerce issued.
 *
 * @return WP_REST_Response|WP_Error
 */
function kaze_account_orders() {
	$user_id = get_current_user_id();

	if ( ! function_exists( 'wc_get_orders' ) ) {
		return new WP_Error( 'kaze_woocommerce_missing', 'WooCommerce is not available.', array( 'status' => 503 ) );
	}

	$orders = wc_get_orders(
		array(
			'customer_id' => $user_id,
			'limit'       => 50,
			'orderby'     => 'date',
			'order'       => 'DESC',
			'paginate'    => false,
		)
	);

	$labels = kaze_order_status_labels();
	$items  = array();

	// Which products this customer has already reviewed, so the order history
	// can offer a review on exactly the items that still need one. Collected in
	// a single query rather than one per line item.
	$reviewed_ids = array();
	$own_reviews  = get_comments(
		array(
			'user_id' => $user_id,
			'type'    => 'review',
			'status'  => 'any',
			'fields'  => 'ids',
		)
	);
	foreach ( $own_reviews as $comment_id ) {
		$reviewed_ids[ (int) get_comment( $comment_id )->comment_post_ID ] = true;
	}

	foreach ( $orders as $order ) {
		$status = $order->get_status();

		$lines = array();
		foreach ( $order->get_items() as $line ) {
			$product    = $line->get_product();
			$product_id = (int) $line->get_product_id();
			$has_review = isset( $reviewed_ids[ $product_id ] );

			// The unit price is derived from the line subtotal, which is before
			// any coupon. `get_total()` is what was actually charged for the
			// line, so a discounted line does not show an inflated unit price.
			$quantity = (int) $line->get_quantity();
			$subtotal = (float) $line->get_subtotal();
			$unit     = $quantity > 0 ? $subtotal / $quantity : $subtotal;

			$lines[] = array(
				'name'         => $line->get_name(),
				'quantity'     => $quantity,
				'total'        => (string) $line->get_total(),
				'subtotal'     => (string) $line->get_subtotal(),
				'unit_price'   => wc_format_decimal( $unit, wc_get_price_decimals() ),
				'image'        => $product ? wp_get_attachment_url( $product->get_image_id() ) : '',
				// Enough for the storefront to link to its own product page and
				// open the review form without the customer hunting for it.
				'product_id'   => $product_id,
				'slug'         => $product ? $product->get_slug() : '',
				// Reviewing requires a completed order, which is exactly what
				// "received" means, so this is the same gate as the reviews API.
				'can_review'   => 'completed' === $status && ! $has_review && $product_id > 0,
				'has_reviewed' => $has_review,
			);
		}

		// Only a completed order has actually been received. Payment confirmed
		// (on-hold / processing) is progress, not a delivery.
		$received = 'completed' === $status;

		// Position in the visible progression, or -1 for a terminal state such as
		// cancelled or refunded. The UI uses this to highlight the current step.
		$stage    = -1;
		$stages   = kaze_order_stages();
		foreach ( $stages as $index => $item ) {
			if ( $item['status'] === $status ) {
				$stage = $index;
				break;
			}
		}

		// Shipping methods, so the customer can see how it is being delivered
		// rather than only that it costs nothing. Empty on this store, which has
		// no shipping zone configured, and the UI says so instead of implying a
		// method exists.
		$shipping_methods = array();
		foreach ( $order->get_shipping_methods() as $method ) {
			$shipping_methods[] = array(
				'name' => $method->get_name(),
				'cost' => (string) $method->get_total(),
			);
		}

		$billing  = kaze_order_address( $order, 'billing' );
		$shipping = kaze_order_address( $order, 'shipping' );

		// True when the two addresses are the same, so the UI can show one block
		// instead of repeating it.
		$same_address = $billing['fields']['address_1'] === $shipping['fields']['address_1']
			&& $billing['fields']['address_2'] === $shipping['fields']['address_2']
			&& $billing['fields']['city'] === $shipping['fields']['city']
			&& $billing['fields']['postcode'] === $shipping['fields']['postcode']
			&& $billing['fields']['country'] === $shipping['fields']['country']
			&& $billing['fields']['state'] === $shipping['fields']['state'];

		// Dates the customer cares about. Formatted server side with the site's
		// timezone and date format, so they match the order emails.
		$format_date = static function ( $date ) {
			return $date ? $date->date_i18n( 'Y-m-d H:i' ) : '';
		};

		$items[] = array(
			'id'               => $order->get_id(),
			'number'           => $order->get_order_number(),
			'date'             => $order->get_date_created() ? $order->get_date_created()->date_i18n( 'Y-m-d' ) : '',
			'date_created'     => $format_date( $order->get_date_created() ),
			'date_paid'        => $format_date( $order->get_date_paid() ),
			'date_completed'   => $format_date( $order->get_date_completed() ),
			'status'           => $status,
			'status_label'     => isset( $labels[ $status ] ) ? $labels[ $status ] : ucwords( str_replace( '-', ' ', $status ) ),
			'received'         => $received,
			'stage'            => $stage,
			// Totals, all as WooCommerce stored them. `total` includes shipping
			// and tax and has the discount already subtracted.
			'total'            => (string) $order->get_total(),
			'subtotal'         => (string) $order->get_subtotal(),
			'discount_total'   => (string) $order->get_discount_total(),
			'shipping_total'   => (string) $order->get_shipping_total(),
			'total_tax'        => (string) $order->get_total_tax(),
			// A refunded order keeps its original total, so without this the
			// account page would show $110 owed on an order that was fully
			// refunded. `get_total()` is not net of refunds in WooCommerce.
			'total_refunded'   => (string) $order->get_total_refunded(),
			'currency'         => $order->get_currency(),
			'coupons'          => array_values( $order->get_coupon_codes() ),
			'payment_method'       => $order->get_payment_method(),
			'payment_method_title' => $order->get_payment_method_title(),
			// Customer's own note to the store, not the internal order notes.
			// Those are admin-only: WooCommerce's `customer_note => true` filter
			// does not reliably exclude them on this version, so they are not
			// exposed at all rather than risk leaking an internal message.
			'customer_note'    => $order->get_customer_note(),
			'shipping_methods' => $shipping_methods,
			'billing'          => $billing,
			'shipping'         => $shipping,
			'same_address'     => $same_address,
			'items'            => $lines,
		);
	}

	return new WP_REST_Response( array( 'orders' => $items ), 200 );
}

/**
 * Shapes a WordPress user for the storefront.
 *
 * Always fetch the user fresh rather than reusing `wp_get_current_user()`: that
 * function returns a cached object, so right after an update it still reports
 * the old name and email even though the database has already changed.
 *
 * @param WP_User $user User record.
 * @return array<string, mixed>
 */
function kaze_user_payload( $user ) {
	return array(
		'user' => array(
			'id'          => (int) $user->ID,
			'username'    => $user->user_login,
			'email'       => $user->user_email,
			'firstName'   => (string) $user->first_name,
			'lastName'    => (string) $user->last_name,
			'displayName' => $user->display_name,
		),
	);
}

/**
 * Returns the signed in customer's profile.
 *
 * @return WP_REST_Response
 */
function kaze_account_profile() {
	return new WP_REST_Response( kaze_user_payload( wp_get_current_user() ), 200 );
}

/**
 * Updates the signed in customer's profile.
 *
 * A blank password leaves the existing one unchanged. Email addresses must be
 * unique, and WooCommerce's billing/shipping names are kept in sync so future
 * checkouts are prefilled correctly.
 *
 * @param WP_REST_Request $request Incoming request.
 * @return WP_REST_Response|WP_Error
 */
function kaze_account_update( WP_REST_Request $request ) {
	$user = wp_get_current_user();
	$data = array( 'ID' => $user->ID );

	$first_name = trim( (string) $request->get_param( 'first_name' ) );
	$last_name  = trim( (string) $request->get_param( 'last_name' ) );
	$email      = sanitize_email( (string) $request->get_param( 'email' ) );
	$password   = (string) $request->get_param( 'password' );

	if ( ! $first_name || ! $last_name ) {
		return new WP_Error( 'kaze_name_required', 'Enter both your first and last name.', array( 'status' => 400 ) );
	}

	if ( ! is_email( $email ) ) {
		return new WP_Error( 'kaze_invalid_email', 'Enter a valid email address.', array( 'status' => 400 ) );
	}

	$existing = email_exists( $email );
	if ( $existing && (int) $existing !== (int) $user->ID ) {
		return new WP_Error( 'kaze_email_exists', 'That email is already used by another account.', array( 'status' => 409 ) );
	}

	$data['first_name']   = $first_name;
	$data['last_name']    = $last_name;
	$data['user_email']   = $email;
	$data['display_name'] = trim( $first_name . ' ' . $last_name );

	if ( $password ) {
		if ( strlen( $password ) < 8 ) {
			return new WP_Error( 'kaze_weak_password', 'Use a password of at least 8 characters.', array( 'status' => 400 ) );
		}
		$data['user_pass'] = $password;
	}

	$updated = wp_update_user( $data );

	if ( is_wp_error( $updated ) ) {
		return new WP_Error( 'kaze_update_failed', $updated->get_error_message(), array( 'status' => 500 ) );
	}

	foreach ( array( 'billing', 'shipping' ) as $context ) {
		update_user_meta( $user->ID, $context . '_first_name', $first_name );
		update_user_meta( $user->ID, $context . '_last_name', $last_name );
		update_user_meta( $user->ID, $context . '_email', $email );
	}

	clean_user_cache( $updated );
	$user = get_user_by( 'id', $updated );

	return new WP_REST_Response( kaze_user_payload( $user ), 200 );
}

/**
 * Product review routes.
 *
 * Reviews live in WordPress as WooCommerce's `review` comment type, so they are
 * visible in wp-admin and count towards the product's real average rating. The
 * GET route is public; writing requires a signed in customer.
 */
add_action(
	'rest_api_init',
	function () {
		register_rest_route(
			'kaze/v1',
			'/products/(?P<id>\d+)/reviews',
			array(
				'methods'             => 'GET',
				'callback'            => 'kaze_product_reviews',
				'permission_callback' => '__return_true',
				'args'                => array(
					'id' => array( 'type' => 'integer', 'required' => true ),
				),
			)
		);

		register_rest_route(
			'kaze/v1',
			'/products/(?P<id>\d+)/reviews',
			array(
				'methods'             => 'POST',
				'callback'            => 'kaze_add_product_review',
				'permission_callback' => 'kaze_is_customer',
				'args'                => array(
					'id'     => array( 'type' => 'integer', 'required' => true ),
					'rating' => array( 'type' => 'integer', 'required' => true ),
					'review' => array( 'type' => 'string', 'required' => true ),
				),
			)
		);

		// Build-time read of the displayed rating for every product. Public and
		// read-only: it returns the same numbers a visitor sees on the page.
		register_rest_route(
			'kaze/v1',
			'/product-ratings',
			array(
				'methods'             => 'GET',
				'callback'            => 'kaze_product_ratings',
				'permission_callback' => '__return_true',
			)
		);
	}
);

/**
 * Checks whether a customer has completed and received an order for a product.
 *
 * Uses order line items rather than the order count, so a purchase of some
 * other item does not earn the right to review this one. Only `completed`
 * orders count: an order awaiting payment or still being prepared has not been
 * received, so the customer cannot judge it yet.
 *
 * @param int $customer_id WordPress user ID.
 * @param int $product_id  WooCommerce product ID.
 * @return bool
 */
function kaze_customer_bought_product( $customer_id, $product_id ) {
	static $cache = array();

	$key = $customer_id . ':' . $product_id;
	if ( isset( $cache[ $key ] ) ) {
		return $cache[ $key ];
	}

	$cache[ $key ] = false;
	if ( ! $customer_id || ! function_exists( 'wc_get_orders' ) ) {
		return false;
	}

	$orders = wc_get_orders(
		array(
			'customer_id' => $customer_id,
			'status'      => 'completed',
			'limit'       => 100,
			'orderby'     => 'date',
			'order'       => 'DESC',
		)
	);

	foreach ( $orders as $order ) {
		foreach ( $order->get_items() as $line ) {
			if ( (int) $line->get_product_id() === (int) $product_id ) {
				$cache[ $key ] = true;
				return true;
			}
		}
	}

	return false;
}

/**
 * Builds the review list and its aggregate for one product.
 *
 * This is the single source of truth for what a shopper sees. The star average
 * and count are derived from the filtered list rather than from WooCommerce's
 * stored `_wc_average_rating` / `_wc_review_count`, because those totals include
 * every approved review. A review written before the order was completed would
 * otherwise move the average even though the review itself is not displayed.
 *
 * Both the product review route and the build-time ratings route call this, so
 * the product header, the structured data and the review list cannot disagree.
 *
 * @param int $product_id WooCommerce product ID.
 * @return array{reviews: array<int, array<string, mixed>>, average: float, count: int}
 */
function kaze_product_review_data( $product_id ) {
	$comments = get_comments(
		array(
			'post_id' => $product_id,
			'type'    => 'review',
			'status'  => 'approve',
			'orderby' => 'comment_date_gmt',
			'order'   => 'DESC',
			'number'  => 50,
		)
	);

	$reviews = array();
	foreach ( $comments as $comment ) {
		$user_id  = (int) $comment->user_id;
		$verified = kaze_customer_bought_product( $user_id, $product_id );

		// Only ratings from a completed order are shown. That is the point at
		// which the customer has actually received and can judge the product.
		if ( ! $verified ) {
			continue;
		}

		$reviews[] = array(
			'id'       => (int) $comment->comment_ID,
			'author'   => $comment->comment_author,
			'rating'   => (int) get_comment_meta( $comment->comment_ID, 'rating', true ),
			'date'     => $comment->comment_date,
			'content'  => wp_strip_all_tags( $comment->comment_content ),
			'verified' => true,
		);
	}

	$count   = count( $reviews );
	$average = 0.0;
	if ( $count > 0 ) {
		$total = 0;
		foreach ( $reviews as $review ) {
			$total += (int) $review['rating'];
		}
		$average = round( $total / $count, 2 );
	}

	return array(
		'reviews' => $reviews,
		'average' => $average,
		'count'   => $count,
	);
}

/**
 * Lists approved reviews for a product, with verified-purchase flags.
 *
 * @param WP_REST_Request $request Incoming request.
 * @return WP_REST_Response|WP_Error
 */
function kaze_product_reviews( WP_REST_Request $request ) {
	$product_id = (int) $request->get_param( 'id' );
	$product    = function_exists( 'wc_get_product' ) ? wc_get_product( $product_id ) : false;

	if ( ! $product ) {
		return new WP_Error( 'kaze_product_not_found', 'Product not found.', array( 'status' => 404 ) );
	}

	$data = kaze_product_review_data( $product_id );

	// JWT Auth sets the current user on REST requests from the Bearer token, so
	// the GET route can tell the browser whether this customer may review.
	$user_id      = get_current_user_id();
	$can_review   = is_user_logged_in() && kaze_customer_bought_product( $user_id, $product_id );
	$has_reviewed = false;
	if ( $user_id ) {
		$mine = get_comments(
			array(
				'post_id' => $product_id,
				'type'    => 'review',
				'user_id' => $user_id,
				'status'  => 'any',
				'number'  => 1,
			)
		);
		$has_reviewed = ! empty( $mine );
	}

	return new WP_REST_Response(
		array(
			'reviews'      => $data['reviews'],
			'average'      => $data['average'],
			'count'        => $data['count'],
			'can_review'   => $can_review && ! $has_reviewed,
			'has_reviewed' => $has_reviewed,
		),
		200
	);
}

/**
 * Returns the displayed rating for every published product, in one call.
 *
 * The storefront is a static build, so product pages are rendered once. The
 * catalog comes from `wc/v3`, whose `average_rating` / `rating_count` cover every
 * approved review, while the review section only shows completed-order reviews.
 * Reading this route at build time keeps the header, the product cards and the
 * structured data on the same numbers the review list uses.
 *
 * @return WP_REST_Response
 */
function kaze_product_ratings() {
	if ( ! function_exists( 'wc_get_products' ) ) {
		return new WP_REST_Response( array( 'ratings' => array() ), 200 );
	}

	$products = wc_get_products(
		array(
			'limit'  => -1,
			'status' => 'publish',
			'return' => 'ids',
		)
	);

	$ratings = array();
	foreach ( $products as $product_id ) {
		$data = kaze_product_review_data( (int) $product_id );
		$ratings[ (string) $product_id ] = array(
			'average' => $data['average'],
			'count'   => $data['count'],
		);
	}

	return new WP_REST_Response( array( 'ratings' => $ratings ), 200 );
}

/**
 * Adds a review for a product on behalf of the signed in customer.
 *
 * @param WP_REST_Request $request Incoming request.
 * @return WP_REST_Response|WP_Error
 */
function kaze_add_product_review( WP_REST_Request $request ) {
	$product_id = (int) $request->get_param( 'id' );
	$rating     = (int) $request->get_param( 'rating' );
	$content    = trim( (string) $request->get_param( 'review' ) );
	$user       = wp_get_current_user();

	$product = function_exists( 'wc_get_product' ) ? wc_get_product( $product_id ) : false;
	if ( ! $product ) {
		return new WP_Error( 'kaze_product_not_found', 'Product not found.', array( 'status' => 404 ) );
	}

	// A review is only meaningful once the customer has completed and received
	// an order for this product.
	if ( ! kaze_customer_bought_product( (int) $user->ID, $product_id ) ) {
		return new WP_Error(
			'kaze_order_not_completed',
			'You can review this product once your order has been completed.',
			array( 'status' => 403 )
		);
	}

	if ( $rating < 1 || $rating > 5 ) {
		return new WP_Error( 'kaze_invalid_rating', 'Choose a rating between 1 and 5.', array( 'status' => 400 ) );
	}

	if ( strlen( $content ) < 10 || strlen( $content ) > 2000 ) {
		return new WP_Error(
			'kaze_invalid_review',
			'Write between 10 and 2000 characters.',
			array( 'status' => 400 )
		);
	}

	// One review per product per customer.
	$existing = get_comments(
		array(
			'post_id' => $product_id,
			'type'    => 'review',
			'user_id' => $user->ID,
			'number'  => 1,
		)
	);
	if ( ! empty( $existing ) ) {
		return new WP_Error(
			'kaze_review_exists',
			'You have already reviewed this product.',
			array( 'status' => 409 )
		);
	}

	$comment_data = array(
		'comment_post_ID'      => $product_id,
		'comment_author'       => trim( $user->first_name . ' ' . $user->last_name ) ?: $user->display_name,
		'comment_author_email' => $user->user_email,
		'comment_content'      => $content,
		'comment_type'         => 'review',
		'comment_parent'       => 0,
		'user_id'              => $user->ID,
		// Set the timestamps up front. wp_new_comment() normally fills these in
		// via wp_filter_comment() before it reaches the flood check, but calling
		// wp_allow_comment() directly skips that step. Without them the flood
		// check compares the previous comment against an empty date, which
		// rejects every review a customer tries to write after their first.
		'comment_date'         => current_time( 'mysql' ),
		'comment_date_gmt'     => current_time( 'mysql', true ),
	);

	// Fill in the fields the flood check and moderation expect (author IP, user
	// agent, and the remaining commentdata defaults) exactly as core would.
	$comment_data = wp_filter_comment( $comment_data );

	// Respect WooCommerce/WordPress moderation settings instead of publishing
	// every review automatically. This is what WooCommerce's own REST controller
	// does with wp_allow_comment().
	$approved = wp_allow_comment( $comment_data, true );
	if ( is_wp_error( $approved ) ) {
		return new WP_Error(
			'kaze_review_rejected',
			$approved->get_error_message(),
			array( 'status' => 400 )
		);
	}
	$comment_data['comment_approved'] = $approved;

	$comment_id = wp_insert_comment( $comment_data );

	if ( ! $comment_id ) {
		return new WP_Error( 'kaze_review_failed', 'Could not save your review.', array( 'status' => 500 ) );
	}

	add_comment_meta( $comment_id, 'rating', $rating, true );

	$approved = '1' === (string) $approved;

	// WooCommerce hooks into `wp_update_comment_count`, so recount explicitly
	// to refresh the product's average rating and review count.
	if ( class_exists( '\\WC_Comments' ) ) {
		\WC_Comments::clear_transients( $product_id );
	}

	return new WP_REST_Response(
		array(
			'success'  => true,
			'message'  => $approved ? 'Review added.' : 'Review awaiting moderation.',
			'id'       => (int) $comment_id,
			'approved' => $approved,
		),
		$approved ? 201 : 202
	);
}
