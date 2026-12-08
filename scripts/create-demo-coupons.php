<?php
/**
 * Creates the demo coupons the storefront's promo code field can be tested with.
 *
 * Idempotent: an existing coupon with the same code is left alone.
 */

$coupons = array(
	array(
		'code'        => 'STILL10',
		'type'        => 'percent',
		'amount'      => 10,
		'description' => '10% off, the code the announcement bar advertises.',
	),
	array(
		'code'        => 'WELCOME5',
		'type'        => 'fixed_cart',
		'amount'      => 5,
		'description' => '5 off any order.',
	),
	array(
		'code'        => 'EXPIRED20',
		'type'        => 'percent',
		'amount'      => 20,
		'description' => 'Expired on purpose, to test the rejection path.',
		'expired'     => true,
	),
);

foreach ( $coupons as $entry ) {
	$existing = new WC_Coupon( $entry['code'] );
	if ( $existing->get_id() ) {
		echo 'exists  ' . $entry['code'] . ' (#' . $existing->get_id() . ")\n";
		continue;
	}

	$coupon = new WC_Coupon();
	$coupon->set_code( $entry['code'] );
	$coupon->set_discount_type( $entry['type'] );
	$coupon->set_amount( $entry['amount'] );
	$coupon->set_description( $entry['description'] );
	$coupon->set_usage_limit( 0 );
	$coupon->set_individual_use( false );
	if ( ! empty( $entry['expired'] ) ) {
		$coupon->set_date_expires( time() - DAY_IN_SECONDS );
	}
	$coupon->save();

	echo 'created ' . $entry['code'] . ' (#' . $coupon->get_id() . ') type=' . $entry['type'] . ' amount=' . $entry['amount'] . "\n";
}

echo "\n--- all coupons ---\n";
$all = get_posts(
	array(
		'post_type'      => 'shop_coupon',
		'numberposts'    => -1,
		'post_status'    => 'any',
		'orderby'        => 'title',
		'order'          => 'ASC',
	)
);
foreach ( $all as $post ) {
	$c = new WC_Coupon( $post->ID );
	echo $c->get_code() . ' | ' . $c->get_discount_type() . ' | ' . $c->get_amount();
	$exp = $c->get_date_expires();
	echo ' | expires=' . ( $exp ? $exp->date( 'Y-m-d' ) : 'never' ) . "\n";
}
